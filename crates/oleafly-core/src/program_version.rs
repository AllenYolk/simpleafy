use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::cmp::Ordering;
use std::fmt::{Display, Formatter};

/// A semantic version, parsed from a `--version` line or a release tag.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ToolchainVersion {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pre: Vec<PrereleaseIdentifier>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
enum PrereleaseIdentifier {
    Numeric(u64),
    Alphanumeric(String),
}

impl ToolchainVersion {
    pub fn parse(value: &str) -> Option<Self> {
        let value = value.trim();
        let value = value.split_once('+').map_or(value, |(version, build)| {
            if valid_identifiers(build) {
                version
            } else {
                ""
            }
        });
        let (core, pre) = match value.split_once('-') {
            Some((core, pre)) => (core, Some(pre)),
            None => (value, None),
        };
        let mut numbers = core.split('.').map(numeric_identifier);
        let major = numbers.next()??;
        let minor = numbers.next()??;
        let patch = numbers.next()??;
        if numbers.next().is_some() {
            return None;
        }
        let pre = match pre {
            None => Vec::new(),
            Some(pre) => {
                if !valid_identifiers(pre) {
                    return None;
                }
                pre.split('.')
                    .map(|identifier| match numeric_identifier(identifier) {
                        Some(number) => Some(PrereleaseIdentifier::Numeric(number)),
                        None if identifier.bytes().all(|byte| byte.is_ascii_digit()) => None,
                        None => Some(PrereleaseIdentifier::Alphanumeric(identifier.to_string())),
                    })
                    .collect::<Option<Vec<_>>>()?
            }
        };
        Some(Self {
            major,
            minor,
            patch,
            pre,
        })
    }

    pub fn is_prerelease(&self) -> bool {
        !self.pre.is_empty()
    }

    pub fn minor_line(&self) -> String {
        format!("{}.{}", self.major, self.minor)
    }
}

fn numeric_identifier(value: &str) -> Option<u64> {
    if value.is_empty()
        || !value.bytes().all(|byte| byte.is_ascii_digit())
        || (value.len() > 1 && value.starts_with('0'))
    {
        return None;
    }
    value.parse().ok()
}

fn valid_identifiers(value: &str) -> bool {
    value.split('.').all(|identifier| {
        !identifier.is_empty()
            && identifier
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    })
}

impl Ord for ToolchainVersion {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| match (self.pre.is_empty(), other.pre.is_empty()) {
                (true, true) => Ordering::Equal,
                (true, false) => Ordering::Greater,
                (false, true) => Ordering::Less,
                (false, false) => self.pre.cmp(&other.pre),
            })
    }
}

impl PartialOrd for ToolchainVersion {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Display for ToolchainVersion {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}.{}.{}", self.major, self.minor, self.patch)?;
        for (index, identifier) in self.pre.iter().enumerate() {
            formatter.write_str(if index == 0 { "-" } else { "." })?;
            match identifier {
                PrereleaseIdentifier::Numeric(number) => write!(formatter, "{number}")?,
                PrereleaseIdentifier::Alphanumeric(text) => formatter.write_str(text)?,
            }
        }
        Ok(())
    }
}

impl Serialize for ToolchainVersion {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for ToolchainVersion {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = String::deserialize(deserializer)?;
        Self::parse(&value)
            .ok_or_else(|| serde::de::Error::custom(format!("invalid version `{value}`")))
    }
}

/// Reads the version out of a program's `--version` output. Only lines whose
/// first token names one of `programs` count, so a warning printed before the
/// real line does not win.
pub fn parse_program_version_output(output: &str, programs: &[&str]) -> Option<ToolchainVersion> {
    output.lines().find_map(|line| {
        let mut tokens = line.split_whitespace();
        let program = tokens.next()?;
        if !programs
            .iter()
            .any(|name| program.eq_ignore_ascii_case(name))
        {
            return None;
        }
        let token = tokens.next()?;
        ToolchainVersion::parse(token.strip_prefix('v').unwrap_or(token))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn version(value: &str) -> ToolchainVersion {
        ToolchainVersion::parse(value).unwrap_or_else(|| panic!("{value} should parse"))
    }

    #[test]
    fn versions_parse_and_order_like_semver() {
        let parsed = version("0.16.0-rc.1");
        assert_eq!((parsed.major, parsed.minor, parsed.patch), (0, 16, 0));
        assert_eq!(parsed.to_string(), "0.16.0-rc.1");
        assert_eq!(parsed.minor_line(), "0.16");
        assert!(parsed.is_prerelease());
        assert!(!version("0.15.1").is_prerelease());
        assert_eq!(version(" 0.15.1 ").to_string(), "0.15.1");
        assert_eq!(version("0.15.1+build.7"), version("0.15.1"));

        let mut ordered = vec![
            version("0.16.0"),
            version("0.16.0-rc.1"),
            version("0.15.1"),
            version("0.16.0-beta.11"),
            version("0.16.0-beta.2"),
            version("0.16.0-beta"),
            version("0.16.0-rc.1.1"),
            version("0.9.9"),
            version("1.0.0"),
            version("0.16.0-1"),
        ];
        ordered.sort();
        let ordered: Vec<String> = ordered.iter().map(ToString::to_string).collect();
        assert_eq!(
            ordered,
            [
                "0.9.9",
                "0.15.1",
                "0.16.0-1",
                "0.16.0-beta",
                "0.16.0-beta.2",
                "0.16.0-beta.11",
                "0.16.0-rc.1",
                "0.16.0-rc.1.1",
                "0.16.0",
                "1.0.0"
            ]
        );

        for invalid in [
            "",
            "0.15",
            "0.15.1.2",
            "v0.15.1",
            "0.15.x",
            "00.15.1",
            "0.015.1",
            "0.15.1-",
            "0.15.1-rc..1",
            "0.15.1-rc.01",
            "0.15.1-rc/1",
            "0.15.1-../x",
            "-1.0.0",
            "0.15.1 0.15.2",
        ] {
            assert_eq!(ToolchainVersion::parse(invalid), None, "{invalid:?}");
        }
    }

    #[test]
    fn versions_serialize_as_plain_strings() {
        let value = serde_json::to_value(version("0.16.0-rc.1")).unwrap();
        assert_eq!(value, serde_json::json!("0.16.0-rc.1"));
        let back: ToolchainVersion = serde_json::from_value(value).unwrap();
        assert_eq!(back, version("0.16.0-rc.1"));
        assert!(serde_json::from_value::<ToolchainVersion>(serde_json::json!("0.16")).is_err());
    }

    #[test]
    fn program_version_lines_name_the_program_they_belong_to() {
        assert_eq!(
            parse_program_version_output("texlab 5.26.0\n", &["texlab"]),
            Some(version("5.26.0"))
        );
        assert_eq!(
            parse_program_version_output("TexLab v5.26.0\n", &["texlab"]),
            Some(version("5.26.0"))
        );
        assert_eq!(
            parse_program_version_output("texlab 5.26.0 (abc1234)\n", &["texlab"]),
            Some(version("5.26.0"))
        );
        assert_eq!(
            parse_program_version_output("\nwarning: noise\ntexlab 5.26.0\n", &["texlab"]),
            Some(version("5.26.0"))
        );
        assert_eq!(
            parse_program_version_output("texlab 5.26.0\n", &["latexmk"]),
            None
        );
        assert_eq!(parse_program_version_output("texlab\n", &["texlab"]), None);
        assert_eq!(
            parse_program_version_output("texlab version unknown\n", &["texlab"]),
            None
        );
        assert_eq!(parse_program_version_output("", &["texlab"]), None);
    }
}
