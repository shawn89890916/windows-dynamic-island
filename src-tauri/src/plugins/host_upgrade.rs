//! Package identities originate in the catalog shipped inside the signed host, not
//! in a mutable mirror response. Downloaded bytes cannot change that trust decision.
use super::*;
use crate::settings::Settings;
use std::fs;
use tauri::AppHandle;

const PENDING: &str = "plugin-host-upgrade.pending";
const COMPLETE: &str = "plugin-host-upgrade.complete";
const PET: &str = "com.island.coopanion";
const PINS: &str = include_str!("../../../plugins/catalog.json");

fn stable(s: &str) -> Option<[u64; 3]> {
    let mut parts = s.split('.');
    let mut result = [0; 3];
    for n in &mut result {
        let part = parts.next()?;
        if part.is_empty()
            || (part.len() > 1 && part.starts_with('0'))
            || !part.bytes().all(|b| b.is_ascii_digit())
        {
            return None;
        }
        *n = part.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

fn eligible(installed: &Value, desc: &Value, host: [u64; 3]) -> bool {
    let Some(old) = installed["manifest"]["version"].as_str().and_then(stable) else {
        return false;
    };
    let Some(new) = desc["version"].as_str().and_then(stable) else {
        return false;
    };
    if installed["source"] != "marketplace"
        || installed["manifest"]["id"] != desc["id"]
        || installed["rejectedHostUpgrade"] == desc["sha256"]
        || old >= new
        || !matches!(desc["sdkVersion"].as_u64(), Some(1 | 2))
    {
        return false;
    }
    match desc["compatibility"].as_str() {
        None | Some("") => true,
        Some(text) => text
            .strip_prefix("Island for Windows ")
            .and_then(|v| v.split_once('+'))
            .is_some_and(|(v, tail)| {
                matches!(tail, "" | " (Windows)") && stable(v).is_some_and(|min| min <= host)
            }),
    }
}

fn same_permissions(old: &Value, new: &Value) -> bool {
    let allowed = old["permissions"].as_array();
    match &new["permissions"] {
        Value::Null => true,
        Value::Array(items) => items
            .iter()
            .all(|p| p.is_string() && allowed.is_some_and(|a| a.contains(p))),
        _ => false,
    }
}
fn staged_dir(root: &Path, id: &str, hash: &str) -> Result<PathBuf, String> {
    if !valid_id(id) || hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid package identity".into());
    }
    Ok(root.join("host-packages").join(id).join(hash))
}
pub(super) fn load_staged(root: &Path, id: &str, hash: &str) -> Result<Loaded, String> {
    let file = staged_dir(root, id, hash)?.join("package.json");
    let f = fs::File::open(file).map_err(|_| "Missing staged package")?;
    let mut text = String::new();
    use std::io::Read;
    f.take(LIMIT + 1)
        .read_to_string(&mut text)
        .map_err(|_| "Unreadable staged package")?;
    decode(&text, id, hash)
}
fn decode(text: &str, id: &str, hash: &str) -> Result<Loaded, String> {
    if text.len() as u64 > LIMIT || digest(text.as_bytes()) != hash {
        return Err("Plugin digest mismatch".into());
    }
    let p: Package = serde_json::from_str(text).map_err(|_| "Invalid plugin package")?;
    if validate(&p)? != id {
        return Err("Plugin identity mismatch".into());
    }
    Ok(Loaded {
        manifest: p.manifest,
        code: p.code,
        css: p.css,
        sha256: hash.into(),
    })
}
pub(crate) fn remember(dir: &Path, marker: &str, previous: &str, version: &str) {
    if crate::update_notice::should_show(marker, previous, version)
        && fs::read_to_string(dir.join(COMPLETE)).as_deref().ok() != Some(version)
    {
        let _ = fs::write(dir.join(PENDING), version);
    }
}
fn allowed(app: &AppHandle) -> bool {
    let s = app.state::<Settings>();
    !s.community_plugins_restricted()
        && s.get("plugins.automaticChecks")
            .is_none_or(|v| v.as_bool() == Some(true))
}
fn advance(app: &AppHandle, installed: &Value, d: &Value) -> Result<(), String> {
    if !allowed(app) {
        return Ok(());
    }
    let root = cache_dir(app)?;
    if let Some(staged) = prepare(&root, installed, d, |u, m| {
        download_with(
            &plugin_http_agent(Duration::from_secs(if m { 8 } else { 30 })),
            u,
        )
    })? {
        crate::settings::advance_installed_package(
            app,
            installed,
            &staged.manifest,
            &staged.sha256,
        )?;
    }
    Ok(())
}

// Do not touch the installed identity. Network IO, full byte verification and
// staging all finish before the native settings transaction can see a new package.
fn prepare(
    root: &Path,
    installed: &Value,
    d: &Value,
    mut read: impl FnMut(&str, bool) -> Result<String, String>,
) -> Result<Option<Loaded>, String> {
    let id = d["id"].as_str().ok_or("missing id")?;
    let ver = d["version"].as_str().ok_or("missing version")?;
    let hash = d["sha256"].as_str().ok_or("missing digest")?;
    let url = d["packageUrl"].as_str().ok_or("missing URL")?;
    let mirror = mirrored_package_url(id, ver, hash, url).ok_or("Not an official release asset")?;
    let before = installed["packageSha256"]
        .as_str()
        .ok_or("Missing installed identity")?;
    // Refuse orphaned/modified caches; never repair by installing a missing plugin.
    let old = load(root, id)
        .ok()
        .filter(|p| p.sha256 == before)
        .or_else(|| load_staged(root, id, before).ok())
        .or_else(|| {
            load_version(root, id, "previous")
                .ok()
                .filter(|p| p.sha256 == before)
        })
        .ok_or("Installed identity cannot be verified")?;
    if old.manifest != installed["manifest"] {
        return Err("Installed manifest mismatch".into());
    }
    let staged = match load_staged(root, id, hash) {
        Ok(p) => p,
        Err(_) => {
            // Mutable legacy aliases may point to a release newer than this host.
            // Try immutable official coordinates first; never trust an alias without its pin.
            let prefix = CATALOG
                .strip_suffix("catalog.json")
                .ok_or("Invalid official catalog")?;
            let immutable = format!("{prefix}{id}-{ver}.island-plugin.json");
            let mut fetch = |u: &str, is_mirror: bool| {
                let text = read(u, is_mirror)?;
                let verified = decode(&text, id, hash)?;
                Ok::<_, String>((text, verified))
            };
            let result = fetch(&mirror, true).or_else(|_| fetch(&immutable, false));
            let (text, verified) = if immutable != url {
                result.or_else(|_| fetch(url, false))?
            } else {
                result?
            };
            if verified.manifest["version"] != ver {
                return Err("Plugin version mismatch".into());
            }
            let path = staged_dir(root, id, hash)?;
            fs::create_dir_all(&path).map_err(|_| "Cannot stage plugin")?;
            write_atomic(&path.join("package.json"), text.as_bytes())?;
            verified
        }
    };
    // New capabilities require explicit user review even for an official package.
    if staged.manifest["version"] != ver {
        return Err("Unexpected staged version".into());
    }
    Ok(same_permissions(&old.manifest, &staged.manifest).then_some(staged))
}
async fn run_once(app: &AppHandle, version: &str) -> Result<(), String> {
    if !allowed(app) {
        return Ok(());
    }
    let host = stable(version).ok_or("Not a stable version")?;
    let catalog: Value = serde_json::from_str(PINS).map_err(|_| "Invalid release catalog")?;
    let rows = app
        .state::<Settings>()
        .get("plugins.installed")
        .unwrap_or_default();
    let Some(rows) = rows.as_array() else {
        return Ok(());
    };
    let pins = catalog["plugins"]
        .as_array()
        .ok_or("Missing release catalog")?;
    let mut failed = false;
    for row in rows {
        if !allowed(app) {
            break;
        }
        if row["source"] != "marketplace" {
            continue;
        }
        if row["manifest"]["id"] == PET {
            #[cfg(feature = "coopanion")]
            if row["enabled"] == true
                && row["customSettings"]["allowSidecar"] == true
                && crate::coopanion::update_on_host_upgrade(app.clone())
                    .await
                    .is_err()
            {
                failed = true;
            }
            continue;
        }
        let Some(d) = pins.iter().find(|p| eligible(row, p, host)) else {
            continue;
        };
        let (a, r, d) = (app.clone(), row.clone(), d.clone());
        if !matches!(
            tauri::async_runtime::spawn_blocking(move || advance(&a, &r, &d)).await,
            Ok(Ok(()))
        ) {
            failed = true;
        }
    }
    if failed {
        Err("Some installed plugins could not update; previous versions retained.".into())
    } else {
        Ok(())
    }
}
fn deferred(app: &AppHandle, value: bool) {
    if app
        .state::<Settings>()
        .get("plugins.hostUpgradeDeferred")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
        != value
    {
        crate::settings::set(app, "plugins.hostUpgradeDeferred", value.into());
    }
}
pub(crate) fn start(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let Ok(dir) = app.path().app_config_dir() else {
        return;
    };
    let version = app.package_info().version.to_string();
    remember(
        &dir,
        &fs::read_to_string(dir.join("update-notice.pending")).unwrap_or_default(),
        &fs::read_to_string(dir.join("update-last-launched")).unwrap_or_default(),
        &version,
    );
    if fs::read_to_string(dir.join(PENDING)).as_deref().ok() != Some(&version)
        || fs::read_to_string(dir.join(COMPLETE)).as_deref().ok() == Some(&version)
    {
        return;
    }
    tauri::async_runtime::spawn(async move {
        for delay in [0, 60, 300] {
            if delay > 0 {
                tokio::time::sleep(Duration::from_secs(delay)).await;
            }
            if run_once(&app, &version).await.is_ok() {
                deferred(&app, false);
                if fs::write(dir.join(COMPLETE), &version).is_ok() {
                    let _ = fs::remove_file(dir.join(PENDING));
                }
                return;
            }
            deferred(&app, true);
            crate::diagnostics::record(
                &app,
                "warn",
                "plugins",
                "Plugin upgrade deferred. Previous versions are still available.",
            );
        }
    });
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_trusted_forward_compatible_release_revisions() {
        let installed = json!({"source":"marketplace","manifest":{"id":"com.test.sample","version":"1.2.9"},"enabled":false});
        let mut candidate = json!({"id":"com.test.sample","version":"1.2.10","sha256":"pin","sdkVersion":2,"compatibility":"Island for Windows 0.9.70+ (Windows)"});
        assert!(eligible(&installed, &candidate, [0, 9, 70]));
        assert!(!eligible(&installed, &candidate, [0, 9, 69]));
        for v in ["1.2.9", "1.2.8", "1.2.10-beta.1", "01.2.11", "1.2.10+beta"] {
            candidate["version"] = json!(v);
            assert!(!eligible(&installed, &candidate, [0, 9, 70]));
        }
        candidate["version"] = json!("1.3.0");
        candidate["compatibility"] = json!("unknown");
        assert!(!eligible(&installed, &candidate, [0, 9, 70]));
        candidate["compatibility"] = Value::Null;
        let mut local = installed.clone();
        local["source"] = json!("file");
        assert!(!eligible(&local, &candidate, [0, 9, 70]));
        let mut rejected = installed;
        rejected["rejectedHostUpgrade"] = candidate["sha256"].clone();
        assert!(!eligible(&rejected, &candidate, [0, 9, 70]));
    }
    #[test]
    fn new_permissions_require_manual_confirmation() {
        assert!(same_permissions(
            &json!({"permissions":["a","b"]}),
            &json!({"permissions":["b"]})
        ));
        assert!(!same_permissions(
            &json!({"permissions":["a"]}),
            &json!({"permissions":["b"]})
        ));
    }
    #[test]
    fn upgrade_marker_is_forward_only_and_does_not_reopen_completed_work() {
        let path =
            std::env::temp_dir().join(format!("island-upgrade-marker-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        remember(&path, "", "", "0.9.71");
        assert!(!path.join(PENDING).exists());
        remember(&path, "0.9.70|0.9.71", "", "0.9.71");
        assert_eq!(fs::read_to_string(path.join(PENDING)).unwrap(), "0.9.71");
        fs::write(path.join(COMPLETE), "0.9.71").unwrap();
        fs::remove_file(path.join(PENDING)).unwrap();
        remember(&path, "", "0.9.70", "0.9.71");
        assert!(!path.join(PENDING).exists());
        fs::remove_dir_all(path).unwrap();
    }
    #[test]
    fn stage_verifies_original_package_bytes_and_identity() {
        let fixture = r#"{"formatVersion":1,"manifest":{"id":"com.example.pet","version":"1.1.0","name":"Test","sdkVersion":2},"code":"test"}"#;
        let hash = digest(fixture.as_bytes());
        assert!(decode(fixture, "com.example.pet", &hash).is_ok());
        assert!(decode(fixture, "com.example.other", &hash).is_err());
        assert!(decode(&fixture.replace("test", "tamper"), "com.example.pet", &hash).is_err());
        assert!(staged_dir(Path::new("plugins"), "../bad", &hash).is_err());
    }
}
#[cfg(test)]
mod filesystem_tests {
    use super::*;
    use serde_json::json;
    fn package(v: &str, perms: Value) -> String {
        json!({"formatVersion":1,"manifest":{"id":"com.test.example","version":v,"name":"Fixture","sdkVersion":2,"permissions":perms},"code":"test"}).to_string()
    }
    #[test]
    fn host_upgrade_stages_only_the_reviewed_package_preserving_old_even_on_failure() {
        let root = std::env::temp_dir().join(format!(
            "island-package-upgrade-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let id = "com.test.example";
        let first = package("1.1.0", json!([]));
        let second = package("1.2.0", json!([]));
        let old = install(&root, &first, None).unwrap();
        let installed = json!({"source":"marketplace","manifest":old.manifest,"packageSha256":old.sha256,"enabled":false,"customSettings":{"theme":"red"}});
        let mut new = json!({"id":id,"version":"1.2.0","sdkVersion":2,"sha256":digest(second.as_bytes()),"packageUrl":"https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/com.test.example-1.2.0.island-plugin.json"});
        assert!(prepare(&root, &installed, &new, |_, _| Err("offline".into())).is_err());
        assert!(
            prepare(&root, &installed, &new, |_, _| Ok(
                second.replace("Fixture", "tampered")
            ))
            .is_err()
        );
        assert_eq!(load(&root, id).unwrap().sha256, old.sha256);
        let mut bad = new.clone();
        bad["packageUrl"] =
            json!("https://unreviewed.test/com.test.example-1.2.0.island-plugin.json");
        assert!(
            prepare(&root, &installed, &bad, |_, _| panic!(
                "untrusted origin fetched"
            ))
            .is_err()
        );
        let staged = prepare(&root, &installed, &new, |_, _| Ok(second.clone()))
            .unwrap()
            .unwrap();
        assert_eq!(
            load_staged(&root, id, &staged.sha256).unwrap().sha256,
            staged.sha256
        );
        assert_eq!(
            prepare(&root, &installed, &new, |_, _| panic!(
                "unexpected second download"
            ))
            .unwrap()
            .unwrap()
            .sha256,
            staged.sha256
        );
        let expanded = package("1.2.0", json!(["new access"]));
        new["sha256"] = json!(digest(expanded.as_bytes()));
        assert!(
            prepare(&root, &installed, &new, |_, _| Ok(expanded.clone()))
                .unwrap()
                .is_none()
        );
        let stagedfile = staged_dir(&root, id, &staged.sha256)
            .unwrap()
            .join("package.json");
        fs::write(stagedfile, expanded).unwrap();
        assert!(load_staged(&root, id, &staged.sha256).is_err());
        assert_eq!(load(&root, id).unwrap().sha256, old.sha256);
        fs::remove_dir_all(&root).unwrap();
    }
}
