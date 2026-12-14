# Security Policy

Squeal Admin handles database credentials and gives full database access to anyone who can sign in, so security reports are taken seriously.

## Reporting a vulnerability

**Please don't open a public issue for security problems.** Report them privately instead:

1. Go to the repository's **Security** tab.
2. Click **Report a vulnerability**.
3. Describe the issue, how to reproduce it, and the version or commit you tested.

You'll get an acknowledgement as soon as possible, usually within a week. Once a fix is available, the issue will be disclosed in the release notes, with credit to you if you'd like.

## Supported versions

Only the latest version on the `main` branch receives security fixes.

## Deployment guidance

Most risk comes from how the app is exposed, not the code itself:

- Don't expose Squeal Admin directly to the internet. Run it on a trusted network, behind a VPN, or behind an HTTPS reverse proxy with its own authentication.
- Set a strong, random `SESSION_SECRET` (`openssl rand -base64 48`) and keep `.env` readable only by the service user (`chmod 600 .env`).
- Keep `ALLOWED_DB_HOSTS` as narrow as possible. It stops the app from being used to reach other hosts on your network.
- Leave `INSECURE_COOKIES=false` unless the app is only reachable over plain HTTP on a trusted network.
- Sign in with MySQL accounts that have only the privileges people need. MySQL's own grants are the real security boundary.
