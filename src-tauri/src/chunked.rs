use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tokio::sync::mpsc;

pub const MARKER: &str = "simpleafy-chunked-message-v1";
pub const CHUNK_BYTES: usize = 256 * 1024;
const WINDOW: u64 = 4;
const ACK_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ChunkedMessage {
    Start {
        marker: &'static str,
        transfer_id: String,
        sequence: u64,
        total_bytes: u64,
    },
    Chunk {
        marker: &'static str,
        transfer_id: String,
        sequence: u64,
        data: String,
    },
    End {
        marker: &'static str,
        transfer_id: String,
        sequence: u64,
    },
}

static ACKS: LazyLock<Mutex<HashMap<String, mpsc::UnboundedSender<u64>>>> =
    LazyLock::new(Default::default);

struct AckGuard(String);

impl Drop for AckGuard {
    fn drop(&mut self) {
        ACKS.lock()
            .expect("chunked ack registry poisoned")
            .remove(&self.0);
    }
}

fn register(transfer_id: &str) -> (AckGuard, mpsc::UnboundedReceiver<u64>) {
    let (tx, rx) = mpsc::unbounded_channel();
    ACKS.lock()
        .expect("chunked ack registry poisoned")
        .insert(transfer_id.to_string(), tx);
    (AckGuard(transfer_id.to_string()), rx)
}

#[tauri::command]
pub fn chunked_ack(transfer_id: String, sequence: u64) {
    let acks = ACKS.lock().expect("chunked ack registry poisoned");
    if let Some(tx) = acks.get(&transfer_id) {
        let _ = tx.send(sequence);
    }
}

pub async fn send_chunked_text(
    channel: &Channel<ChunkedMessage>,
    text: &str,
) -> Result<(), String> {
    let transfer_id = uuid_like();
    let mut acked: u64 = 0;
    let (_guard, mut rx) = register(&transfer_id);
    let send = |message| {
        channel
            .send(message)
            .map_err(|e| format!("chunked send failed: {e}"))
    };
    send(ChunkedMessage::Start {
        marker: MARKER,
        transfer_id: transfer_id.clone(),
        sequence: 0,
        total_bytes: text.len() as u64,
    })?;
    let mut sequence: u64 = 1;
    let mut rest = text;
    while !rest.is_empty() {
        let mut cut = rest.len().min(CHUNK_BYTES);
        while !rest.is_char_boundary(cut) {
            cut -= 1;
        }
        let (head, tail) = rest.split_at(cut);
        send(ChunkedMessage::Chunk {
            marker: MARKER,
            transfer_id: transfer_id.clone(),
            sequence,
            data: head.to_string(),
        })?;
        while sequence.saturating_sub(acked) >= WINDOW {
            match tokio::time::timeout(ACK_TIMEOUT, rx.recv()).await {
                Ok(Some(sequence_acked)) => acked = acked.max(sequence_acked.min(sequence)),
                Ok(None) => return Err("chunked ack channel closed".to_string()),
                Err(_) => return Err("chunked ack timeout".to_string()),
            }
        }
        sequence += 1;
        rest = tail;
    }
    send(ChunkedMessage::End {
        marker: MARKER,
        transfer_id,
        sequence,
    })
}

fn uuid_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    format!("transfer-{nanos}-{:x}", std::process::id())
}

const MAX_APP_LOG_READ_BYTES: usize = 8 * 1024 * 1024;

#[tauri::command]
pub async fn read_app_log_chunked(
    max_bytes: usize,
    channel: Channel<ChunkedMessage>,
) -> Result<(), String> {
    let text = crate::project::read_app_log(max_bytes.min(MAX_APP_LOG_READ_BYTES))?;
    send_chunked_text(&channel, &text).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn capture() -> (Channel<ChunkedMessage>, std::sync::mpsc::Receiver<Value>) {
        let (tx, rx) = std::sync::mpsc::channel();
        let channel = Channel::new(move |body| {
            tx.send(body.deserialize()?).unwrap();
            Ok(())
        });
        (channel, rx)
    }

    #[tokio::test]
    async fn empty_text_is_start_then_end() {
        let (channel, frames) = capture();
        send_chunked_text(&channel, "").await.unwrap();
        let frames: Vec<_> = frames.try_iter().collect();
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[0]["kind"], "start");
        assert_eq!(frames[0]["total_bytes"], 0);
        assert_eq!(frames[1]["kind"], "end");
        assert_eq!(frames[1]["sequence"], 1);
    }

    #[tokio::test]
    async fn short_text_is_one_chunk_between_start_and_end() {
        let (channel, frames) = capture();
        send_chunked_text(&channel, "hello").await.unwrap();
        let frames: Vec<_> = frames.try_iter().collect();
        assert_eq!(frames.len(), 3);
        assert_eq!(frames[0]["total_bytes"], 5);
        assert_eq!(frames[1]["kind"], "chunk");
        assert_eq!(frames[1]["data"], "hello");
        assert_eq!(frames[2]["kind"], "end");
        for (sequence, frame) in frames.iter().enumerate() {
            assert_eq!(frame["marker"], "simpleafy-chunked-message-v1");
            assert_eq!(frame["transfer_id"], frames[0]["transfer_id"]);
            assert_eq!(frame["sequence"], sequence);
        }
    }

    #[tokio::test]
    async fn long_text_splits_on_char_boundaries_in_order() {
        let text = "a".repeat(CHUNK_BYTES - 1) + "界📝";
        let (channel, frames) = capture();
        send_chunked_text(&channel, &text).await.unwrap();
        let frames: Vec<_> = frames.try_iter().collect();
        assert_eq!(frames.len(), 4);
        assert_eq!(frames[0]["total_bytes"], text.len());
        assert_eq!(frames[1]["data"], &text[..CHUNK_BYTES - 1]);
        assert_eq!(frames[2]["data"], "界📝");
        assert_eq!(frames[3]["sequence"], 3);
    }

    #[tokio::test]
    async fn acks_are_ignored_for_unknown_transfers() {
        let text = "x".repeat(CHUNK_BYTES * WINDOW as usize);
        let (channel, frames) = capture();
        let sending = send_chunked_text(&channel, &text);
        tokio::pin!(sending);
        assert!(futures_util::poll!(&mut sending).is_pending());
        let start = frames.try_recv().unwrap();
        let id = start["transfer_id"].as_str().unwrap();
        assert_eq!(frames.try_iter().count(), WINDOW as usize);
        chunked_ack("nobody".into(), 1);
        assert!(futures_util::poll!(&mut sending).is_pending());
        chunked_ack(id.into(), 1);
        sending.await.unwrap();
        assert_eq!(frames.try_recv().unwrap()["kind"], "end");
        assert!(!ACKS.lock().unwrap().contains_key(id));
    }

    #[tokio::test]
    async fn failed_sends_release_the_transfer() {
        let (tx, rx) = std::sync::mpsc::channel();
        let channel = Channel::new(move |body| {
            tx.send(body.deserialize::<Value>()?).unwrap();
            Err(tauri::Error::Io(std::io::Error::other("closed")))
        });
        let error = send_chunked_text(&channel, "log").await.unwrap_err();
        assert!(error.starts_with("chunked send failed:"), "{error}");
        let start = rx.try_recv().unwrap();
        assert!(!ACKS
            .lock()
            .unwrap()
            .contains_key(start["transfer_id"].as_str().unwrap()));
    }
}
