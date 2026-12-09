//! The signals that end a long-running command. `termination()` resolves on the
//! first of them; the helper's own serving loop went away with Research Tasks.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Termination {
    Interrupt,
    Terminate,
    Hangup,
    Break,
    Close,
    Logoff,
    Shutdown,
}

fn registered<T>(
    signal: Termination,
    made: std::io::Result<T>,
    failed: &mut impl FnMut(Termination, std::io::Error),
) -> Option<T> {
    made.map_err(|error| failed(signal, error)).ok()
}

#[cfg(unix)]
pub struct Terminations {
    interrupt: Option<tokio::signal::unix::Signal>,
    terminate: Option<tokio::signal::unix::Signal>,
    hangup: Option<tokio::signal::unix::Signal>,
}

#[cfg(unix)]
impl Terminations {
    pub fn register(mut failed: impl FnMut(Termination, std::io::Error)) -> Terminations {
        use tokio::signal::unix::{signal, SignalKind};
        Terminations {
            interrupt: registered(
                Termination::Interrupt,
                signal(SignalKind::interrupt()),
                &mut failed,
            ),
            terminate: registered(
                Termination::Terminate,
                signal(SignalKind::terminate()),
                &mut failed,
            ),
            hangup: if hangup_ignored() {
                None
            } else {
                registered(
                    Termination::Hangup,
                    signal(SignalKind::hangup()),
                    &mut failed,
                )
            },
        }
    }

    pub async fn next(&mut self) -> Termination {
        let Terminations {
            interrupt,
            terminate,
            hangup,
        } = self;
        tokio::select! {
            Some(()) = async move { interrupt.as_mut()?.recv().await } => Termination::Interrupt,
            Some(()) = async move { terminate.as_mut()?.recv().await } => Termination::Terminate,
            Some(()) = async move { hangup.as_mut()?.recv().await } => Termination::Hangup,
            else => std::future::pending().await,
        }
    }
}

#[cfg(unix)]
fn hangup_ignored() -> bool {
    // SAFETY: a zeroed sigaction is valid, and a null new action only reads SIGHUP's disposition into it.
    unsafe {
        let mut current: libc::sigaction = std::mem::zeroed();
        libc::sigaction(libc::SIGHUP, std::ptr::null(), &mut current) == 0
            && current.sa_sigaction == libc::SIG_IGN
    }
}

#[cfg(windows)]
pub struct Terminations {
    interrupt: Option<tokio::signal::windows::CtrlC>,
    ctrl_break: Option<tokio::signal::windows::CtrlBreak>,
    close: Option<tokio::signal::windows::CtrlClose>,
    logoff: Option<tokio::signal::windows::CtrlLogoff>,
    shutdown: Option<tokio::signal::windows::CtrlShutdown>,
}

#[cfg(windows)]
impl Terminations {
    pub fn register(mut failed: impl FnMut(Termination, std::io::Error)) -> Terminations {
        use tokio::signal::windows::{ctrl_break, ctrl_c, ctrl_close, ctrl_logoff, ctrl_shutdown};
        Terminations {
            interrupt: registered(Termination::Interrupt, ctrl_c(), &mut failed),
            ctrl_break: registered(Termination::Break, ctrl_break(), &mut failed),
            close: registered(Termination::Close, ctrl_close(), &mut failed),
            logoff: registered(Termination::Logoff, ctrl_logoff(), &mut failed),
            shutdown: registered(Termination::Shutdown, ctrl_shutdown(), &mut failed),
        }
    }

    pub async fn next(&mut self) -> Termination {
        let Terminations {
            interrupt,
            ctrl_break,
            close,
            logoff,
            shutdown,
        } = self;
        tokio::select! {
            Some(()) = async move { interrupt.as_mut()?.recv().await } => Termination::Interrupt,
            Some(()) = async move { ctrl_break.as_mut()?.recv().await } => Termination::Break,
            Some(()) = async move { close.as_mut()?.recv().await } => Termination::Close,
            Some(()) = async move { logoff.as_mut()?.recv().await } => Termination::Logoff,
            Some(()) = async move { shutdown.as_mut()?.recv().await } => Termination::Shutdown,
            else => std::future::pending().await,
        }
    }
}

pub(crate) fn log_unregistered(signal: Termination, error: std::io::Error) {
    if let Some(root) = crate::app_paths::data_root() {
        let _ = simpleafy_core::app_log::AppLog::at(&root).write(&format!(
            "The command line couldn't listen for {signal:?}: {error}"
        ));
    }
}

pub(crate) fn termination() -> impl std::future::Future<Output = ()> {
    let mut terminations = Terminations::register(log_unregistered);
    async move {
        terminations.next().await;
    }
}
