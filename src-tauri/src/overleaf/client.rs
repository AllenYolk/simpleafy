use std::path::Path;

#[cfg(test)]
pub(crate) use simpleafy_online::client::Dashboard;

use super::errors::app_error;

pub(crate) const USER_AGENT: &str = concat!("Simpleafy/", env!("CARGO_PKG_VERSION"));

#[derive(Clone)]
pub(crate) struct Http {
    inner: simpleafy_online::client::Http,
    pub base: String,
}

impl Http {
    pub(crate) fn new(base: &str) -> Result<Self, String> {
        let inner = simpleafy_online::client::Http::new(base, USER_AGENT).map_err(app_error)?;
        Ok(Self {
            base: inner.base.clone(),
            inner,
        })
    }

    pub(crate) fn online(&self) -> &simpleafy_online::client::Http {
        &self.inner
    }

    #[cfg(test)]
    pub(crate) async fn dashboard(&self, cookie: &str) -> Result<Dashboard, String> {
        self.inner.dashboard(cookie).await.map_err(app_error)
    }

    pub(crate) async fn download_zip(
        &self,
        cookie: &str,
        project_id: &str,
        destination: &Path,
        progress: impl FnMut(u64, Option<u64>),
    ) -> Result<u64, String> {
        self.inner
            .download_zip(cookie, project_id, destination, progress)
            .await
            .map_err(app_error)
    }
}

pub(crate) fn is_expired(error: &str) -> bool {
    error.contains("\"overleaf.session_expired\"")
}
