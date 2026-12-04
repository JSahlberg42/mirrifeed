# Security Policy

## Supported Versions

Security fixes are applied to the latest release on the `main` branch.

| Version | Supported |
| --- | --- |
| `1.x` (`main`) | Yes |
| `< 1.0.0` | No |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Instead, please report suspected vulnerabilities privately using **GitHub Private Vulnerability Reporting**:

1. Navigate to the repository's **Security** tab: https://github.com/JSahlberg42/mirrifeed/security/advisories/new
2. Click **"Report a vulnerability"** and provide as much detail as possible:
   - Affected component(s) and file path(s)
   - Steps to reproduce or proof-of-concept
   - Potential impact and suggested remediation (if any)

### What to Expect

- **Acknowledgement:** Within 72 hours of receiving your report.
- **Assessment & updates:** We will confirm reproducibility, assess severity, and coordinate a fix and disclosure timeline with you.
- **Credit:** Reporters who follow responsible disclosure will be credited in the security advisory and release notes unless they prefer to remain anonymous.

## Security Design Overview

mirriFeed includes several built-in safeguards (detailed further in [`docs/architecture.md`](docs/architecture.md#security-architecture)):

- **Privacy-preserving media handling:** Every uploaded image is decoded, verified, resized, and re-encoded to WebP via `sharp`, stripping all EXIF (including GPS), XMP, and ICC metadata.
- **Authentication hardening:** `bcrypt` password hashing, constant-time login comparison against a dummy hash for unknown accounts, HS256 JWTs in `HttpOnly` + `SameSite=Lax` + `Secure` (in production) cookies.
- **Defense in depth:** Strict Zod validation on all inputs, parameterized PostgreSQL queries, Helmet HTTP security headers, dual-tier rate limiting, path-traversal guards in `LocalDiskStorage`, non-root Docker containers, and a hardened systemd unit.
