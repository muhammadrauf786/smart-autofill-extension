# Security Policy

Supported version: v0.1.0, the initial public release.

Known limits: no survey records are bundled and record data files are gitignored. The manifest declares JSON files web accessible, so never bundle a service account key or real records in a public build. Sheet identifiers in the code are placeholders. Duplicate checking fails open when the sheet cannot be read, matching is name substring, and submission success is assumed rather than confirmed from the response sheet. Use only on forms and records you own, with authorisation.

Report vulnerabilities through the repository issue tracker without sensitive details, or contact the maintainer through his public profile. Never paste real records, sheet identifiers or credentials into an issue.
