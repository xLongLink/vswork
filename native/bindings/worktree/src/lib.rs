use napi::Env;
use napi::Task;
use napi::bindgen_prelude::AsyncTask;
use napi_derive::napi;

pub struct Selection {
    ignored: String,
    included: String,
    directories: String,
    tracked: String,
    excluded: Vec<String>,
}

#[napi]
impl Task for Selection {
    type Output = Vec<String>;
    type JsValue = Vec<String>;

    fn compute(&mut self) -> napi::Result<Self::Output> {
        Ok(vswork_worktree::select(
            &self.ignored,
            &self.included,
            &self.directories,
            &self.tracked,
            &self.excluded,
        ))
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> napi::Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
pub fn select_paths(
    ignored: String,
    included: String,
    directories: String,
    tracked: String,
    excluded: Vec<String>,
) -> AsyncTask<Selection> {
    AsyncTask::new(Selection {
        ignored,
        included,
        directories,
        tracked,
        excluded,
    })
}
