---
slug: authentication-and-authorization
title: Authentication and authorization
section: security
upgraded: true
socratic: true
readFirst:
  - security-basics
  - http-https-tls
sources:
  - id: wiki-authn
    title: Wikipedia, Authentication
    url: https://en.wikipedia.org/wiki/Authentication
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-session
    title: OWASP Cheat Sheet Series, Session Management
    url: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-jwt
    title: Wikipedia, JSON Web Token
    url: https://en.wikipedia.org/wiki/JSON_Web_Token
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-jwt
    title: OWASP Cheat Sheet Series, JSON Web Token for Java
    url: https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-top10
    title: OWASP Top 10
    url: https://owasp.org/www-project-top-ten/
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-abac
    title: Wikipedia, Attribute-based access control
    url: https://en.wikipedia.org/wiki/Attribute-based_access_control
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-oauth
    title: Wikipedia, OAuth
    url: https://en.wikipedia.org/wiki/OAuth
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-oidc
    title: Wikipedia, OpenID
    url: https://en.wikipedia.org/wiki/OpenID
    license: CC BY-SA 4.0
    use: reworded
  - id: mdn-401
    title: MDN Web Docs, 401 Unauthorized
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/401
    license: CC BY-SA 2.5
    use: reworded
  - id: mdn-403
    title: MDN Web Docs, 403 Forbidden
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/403
    license: CC BY-SA 2.5
    use: reworded
  - id: wiki-rbac
    title: Wikipedia, Role-based access control
    url: https://en.wikipedia.org/wiki/Role-based_access_control
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What is the difference between authentication and authorization?
    options:
      - Authentication checks who you are; authorization checks what you may do
      - Authentication is for APIs; authorization is for websites
      - Authorization always comes first
      - They are the same
    correct: 0
    explanation: Prove identity first, then check permissions on each action.
  - prompt: With server-side sessions, what does the browser hold?
    options:
      - The whole user record
      - Nothing
      - The user's password
      - A random session ID in a cookie; the data lives on the server
    correct: 3
    explanation: The server looks the ID up in a session store, often Redis.
  - prompt: Why can any service verify a JWT without calling the auth server?
    options:
      - JWTs never expire
      - JWTs are encrypted with the user's password
      - The token is signed, so a service with the key can check it was not changed
      - Every service stores every token
    correct: 2
    explanation: The signature proves who issued it; the claims say who the user is and when it expires.
  - prompt: What is the main weakness of long-lived JWTs?
    options:
      - They are too small
      - They are hard to revoke before they expire
      - They cannot hold a user ID
      - They only work in Java
    correct: 1
    explanation: Use short-lived access tokens plus refresh tokens, or a deny list.
  - prompt: What is OAuth 2.0 for?
    options:
      - Letting a user grant an app limited access to their data on another service without sharing their password
      - Encrypting disks
      - Load balancing
      - Hashing passwords
    correct: 0
    explanation: OAuth is about delegated authorization; OpenID Connect adds login on top.
  - prompt: What does OpenID Connect add to OAuth 2.0?
    options:
      - Rate limiting
      - A database
      - Payment processing
      - An ID token that tells the app who the user is
    correct: 3
    explanation: OIDC is an identity layer, used for "Sign in with ..." buttons.
  - prompt: In role-based access control, permissions are attached to...
    options:
      - Each HTTP request individually
      - Database tables only
      - Roles, and users are given roles
      - IP addresses
    correct: 2
    explanation: e.g. an "editor" role can publish; users get the role instead of each permission.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import OAuthCodeFlow from '#lib/diagrams/OAuthCodeFlow.svelte';
	import TokenAuthFlow from '#lib/diagrams/TokenAuthFlow.svelte';
</script>

Almost every production system must answer two distinct security questions on every request: **who is calling**, and **what are they allowed to do**? Blurring those two steps — or choosing the wrong session, token, or delegation model — is behind some of the most expensive data breaches on the web.

## What it is

**<Term id="authentication">Authentication</Term>** (**authn**) proves who a user or service is, using one or more factors: something you know (password), something you have (hardware security key, passkey, TOTP authenticator, client <Term id="tls">TLS</Term> certificate), or something you are (biometrics). **<Term id="authorization">Authorization</Term>** (**authz**) decides what that authenticated identity is permitted to read, create, modify, or delete. <Src id="wiki-authn" />

Authentication always happens **first**; authorization is then enforced on **every single action** and **every specific resource** (applying the principle of <Term id="least-privilege">least privilege</Term>). Knowing that a caller is Alice (`user_id = 42`) tells you nothing about whether Alice is allowed to view invoice `#9081`.

## How it works

### Stateful server-side sessions

In a traditional browser application, after a user logs in, the server generates a cryptographically random, high-entropy **session ID** (at least 128 bits), saves the session payload (`user_id`, roles, login timestamp, expiry) in a fast server-side store such as Redis or a database, and sends only the opaque ID to the browser inside a `Set-Cookie` header. <Src id="owasp-session" />

On every subsequent <Term id="http">HTTP</Term> request, the browser automatically attaches the cookie, and the server looks up the session ID in Redis. Hardening that cookie is mandatory:

- **`Secure`**: transmit only over HTTPS.
- **`HttpOnly`**: block JavaScript (`document.cookie`) from reading the cookie, neutralizing token theft via <Term id="xss">XSS</Term>.
- **`SameSite=Lax` (or `Strict`)**: block cross-site requests from attaching the cookie, defending against CSRF.
- **Session rotation**: always mint a fresh session ID upon login or privilege escalation to prevent session fixation. <Src id="owasp-session" />

Because the server owns the session state, **revocation is instant**: deleting the key in Redis immediately logs out a compromised device or a terminated employee.

### Stateless tokens (JWT) and refresh rotation

A **<Term id="jwt">JSON Web Token</Term>** (JWT) flips the model: instead of storing session state on the server, the auth server puts claims — such as subject (`sub`), issuer (`iss`), audience (`aud`), scopes/roles, and expiration (`exp`) — inside a compact, signed string with three Base64URL-encoded parts: `header.payload.signature`. <Src id="wiki-jwt" />

Because the token is signed (ideally with an asymmetric key pair such as **RS256** or **ES256** so the auth server holds the private key while every downstream service caches the public keys via a `/.well-known/jwks.json` endpoint), any API or service in a <Term id="microservices">microservices</Term> fleet can verify authenticity and expiry **locally in microseconds** with zero database lookup. <Src id="wiki-jwt" />

Two critical rules apply to JWTs:

1. **Signed is NOT encrypted.** Anyone who intercepts a JWT can Base64-decode its payload in one line of code. Never place passwords, SSNs, or internal secrets inside JWT claims.
2. **Short-lived access tokens + revocable refresh tokens.** Because a stateless JWT remains valid until `exp` passes, you cannot "delete" it from a central store without reintroducing a lookup. Production systems therefore issue **short-lived access tokens** (typically 5–15 minutes) paired with **long-lived, opaque refresh tokens** stored hashed in the auth database. When the access token expires, the client calls `/token/refresh`; if the user was banned or logged out, the auth server refuses to mint a new access token. <Src id="owasp-jwt" /> Using **refresh token rotation** (issuing a brand-new refresh token on every use and revoking the entire token family if an old token is ever replayed) detects stolen refresh tokens immediately.

In a typical API call, the client sends the token in the `Authorization: Bearer eyJhbGci...` header. The API validates the signature, `iss`, `aud`, and `exp`, then checks permissions. A missing, malformed, or expired credential returns **401 Unauthorized** (meaning _unauthenticated_); a valid identity lacking permission for the target resource returns **403 Forbidden**. <Src id="mdn-401" /> <Src id="mdn-403" />

<TokenAuthFlow />

<SocraticStep
label="Design safe token revocation"
prompt="Your mobile banking API issues stateless JWT access tokens with a 30-day expiration (`exp`) so users stay logged in for a month without hitting the auth server. A user reports their phone stolen and clicks 'Log out of all devices' on the web. Why does this design fail, and how do you fix it?"
options={[
'Because stateless JWTs stay valid until `exp` passes (30 days!), the thief keeps full API access for a month; fix it by using **short-lived access tokens (5–15 min)** plus **revocable refresh tokens** (and optionally a small Redis deny-list of revoked `jti` IDs for immediate high-risk kill switches)',
'Simply tell the stolen phone to delete the JWT from local storage',
'Encrypt the JWT payload with AES so it revokes itself automatically'
]}
correct={0}
nudge="The API verifies JWTs locally using only the signature and `exp` timestamp — it does not call the auth server. If `exp` is 30 days away, how long can the thief keep using that token?"
devilsAdvocate={{
		prompt: 'If you keep a Redis deny-list of revoked JWT `jti` IDs and check Redis on every single API request, did you just reinvent server-side sessions?',
		options: [
			'Mostly yes for the lookup cost — though a deny-list only stores recently revoked tokens for up to 5–15 minutes (tiny memory footprint, easily cached locally or checked only on high-risk endpoints like wire transfers)',
			'No, checking Redis on every request is completely stateless'
		],
		correct: 0,
		note: 'Always weigh the complexity: if you need instant global revocation on every single endpoint of a single-domain web app, Redis sessions are simpler than JWT + deny-list.'
	}}
>

Long-lived stateless JWTs are a classic security footgun. Keep access token lifetimes short (5–15 minutes), store revocable refresh tokens server-side with rotation, and reserve a short-TTL deny-list (`jti` or `user_id` + `revoked_before` timestamp) for high-stakes actions where even a 5-minute window is unacceptable. <Src id="owasp-jwt" />

</SocraticStep>

### Delegated access: OAuth 2.0, PKCE, and OpenID Connect

**<Term id="oauth">OAuth 2.0</Term>** solves a different problem: **delegated authorization** — letting a user grant a third-party app limited access to their data on another service (for example, letting Calendly read your Google Calendar) without ever handing over their password. <Src id="wiki-oauth" />

In the standard **Authorization Code Flow**:

1. The app redirects the user's browser to the authorization server with its `client_id`, `redirect_uri`, requested `scope` (e.g. `read:calendar`), and a random `state` token (to prevent CSRF).
2. The user authenticates at the authorization server and approves the requested scopes.
3. The authorization server redirects back to `redirect_uri` with a short-lived, single-use **authorization code**.
4. The app's back end exchanges that code — over a direct server-to-server TLS call authenticated with its `client_secret` — for an **access token** (and optionally a refresh token).
5. The app calls the resource API using the access token.

<OAuthCodeFlow />

Mobile apps and single-page web apps (SPAs) are **public clients**: they cannot safely hide a `client_secret` inside shipped JavaScript or an app binary. They therefore use **PKCE** (Proof Key for Code Exchange): before redirecting, the client generates a random `code_verifier`, hashes it into a `code_challenge`, and sends the hash in step 1. In step 4, it sends the raw `code_verifier`. Even if malware intercepts the authorization code in the redirect URL, it cannot exchange it without the verifier. <Src id="wiki-oauth" />

**OpenID Connect (OIDC)** is a thin identity layer built directly on top of OAuth 2.0. When the app requests the `openid` scope, the authorization server returns an **ID token** (a signed JWT containing `sub`, `email`, `name`, `iss`, and `aud`) alongside the access token. OAuth 2.0 answers _"what may this app access?"_; OIDC answers _"who is this user?"_ — powering "Sign in with Google/Apple" and enterprise single sign-on (SSO). <Src id="wiki-oidc" />

### Authorization models: RBAC, ABAC, and ReBAC

Once identity is verified, how do you decide whether the action is allowed?

- **<Term id="rbac">Role-Based Access Control (RBAC)</Term>** attaches permissions to roles (`viewer`, `editor`, `admin`) and assigns roles to users. It is easy to audit and covers 80% of business apps cleanly. <Src id="wiki-rbac" />
- **Attribute-Based Access Control (ABAC)** evaluates policies over attributes of the user, resource, action, and environment — for example, _"allow `edit` if `user.department == doc.department` AND `request.ip in corporate_vpn` AND `doc.status != 'locked'`"_. <Src id="wiki-abac" />
- **Relationship-Based Access Control (ReBAC)** models permissions as a graph of relationships (`user:alice` is `editor` of `folder:Q4`, which is `parent` of `doc:budget`), popularized by Google Zanzibar for fine-grained sharing in Google Docs, GitHub, and Notion.

<SocraticStep
label="Catch Broken Object Level Authorization (BOLA)"
prompt="Your API verifies the caller's JWT at the API gateway and checks that `role == 'customer'`. Then the handler for `GET /api/invoices/9081` runs `SELECT * FROM invoices WHERE id = 9081` and returns the row. Alice (`user_id = 42`, role `customer`) changes the URL from `/invoices/4201` to `/invoices/9081` and sees Bob's invoice. What went wrong?"
options={[
'The API checked coarse role (`customer`) but never verified **object-level ownership** (`WHERE id = $1 AND owner_id = $2`) — classic Broken Object Level Authorization (BOLA / IDOR)',
'The JWT was not encrypted with AES',
'The API should have returned 401 instead of 200'
]}
correct={0}
nudge="Alice IS authenticated and DOES have the `customer` role. What specific check was missing between Alice's `sub` claim and invoice `9081`?"
devilsAdvocate={{
		prompt: 'Would switching invoice IDs from sequential integers (`9081`) to random UUIDs fix this vulnerability by itself?',
		options: [
			'No — UUIDs make guessing harder (defense in depth), but if a UUID leaks in logs, URLs, or shared links, the missing server-side ownership check still exposes Bob\'s data',
			'Yes — UUIDs completely replace server-side authorization checks'
		],
		correct: 0,
		note: 'Never rely on obscure IDs for security; always enforce ownership/relationship checks in the service layer on every request.'
	}}
>

**Broken Access Control** (including BOLA/IDOR) is the **#1 risk in the OWASP Top 10**. <Src id="owasp-top10" /> Coarse authentication and role checks at the gateway are never enough — every service endpoint must verify that the authenticated caller is authorized to act on that **specific object ID**.

</SocraticStep>

## Worked example

Suppose you are sizing the auth layer for a SaaS platform with **10 million monthly active users**, **2 million daily active users**, and **50,000 API requests/second** across 12 microservices behind an API gateway (<Term id="reverse-proxy">reverse proxy</Term>).

**Step 1, compare Redis session lookups vs. local JWT verification.**
- With **Redis sessions**, every API request triggers 1 Redis lookup: **50,000 QPS** to the session cluster. If each session record is ~500 bytes and 2 million users are active simultaneously, memory is `2,000,000 × 500 B ≈ 1 GB` — easily fitting in a replicated Redis cluster, though every request adds ~0.5–1 ms of network hop and makes Redis a Tier-0 availability dependency.
- With **asymmetric JWTs (ES256) + JWKS caching**, the API gateway and services cache the auth server's public key (<Term id="cache">cache</Term> <Term id="ttl">TTL</Term> ~1 hour) and verify signatures locally in ~0.05 ms with **0 QPS** to the auth server on normal API calls.

**Step 2, size the refresh-token endpoint traffic.** Suppose access tokens expire every **15 minutes** (`900 seconds`) and **900,000 users** are actively using the app during peak hour, refreshing once every 15 minutes.

<Checkpoint
	prompt="If 900,000 concurrent active users each refresh their 15-minute (900-second) access token once every 900 seconds uniformly, what is the average request rate (in requests per second) hitting your `/token/refresh` endpoint?"
	answer={1000}
	unit="RPS"
	tolerance={0.05}
	nudge="Divide the number of active users (900,000) by the token lifetime in seconds (900 s)."
	explanation="`900,000 / 900 s = 1,000 RPS`! That is 50× lower than the 50,000 RPS API load, making it trivial for the auth server to validate and rotate refresh tokens in Postgres/Redis while keeping every revoked user locked out within at most 15 minutes."
/>

**Step 3, layer authn at the edge and authz in each service.**
1. The **API gateway** terminates TLS, applies <Term id="rate-limiting">rate limiting</Term> (strictly throttling `/login` and `/token/refresh` to block credential stuffing), verifies the JWT signature and `exp`, and forwards signed internal identity headers (or the verified JWT) to downstream services.
2. Each **downstream microservice** (e.g., `BillingService`) reads `sub` and `tenant_id` from the verified token and enforces object-level authorization (`WHERE invoice_id = $1 AND tenant_id = $2`).
3. For **service-to-service** calls inside the cluster, services authenticate to each other using **mTLS** (mutual TLS with short-lived SPIFFE/SPIRE certificates) or OAuth 2.0 `client_credentials` tokens so a compromised pod cannot impersonate another service.

## In the real world

- **Auth0, Okta, Cognito, and Clerk (Managed Identity Providers).** Most engineering teams avoid rolling their own password hashing, MFA, OAuth/OIDC flows, and breach detection. Delegating authentication to a battle-tested identity provider eliminates subtle crypto bugs (like JWT `alg: none` bypasses or timing attacks) while letting engineers focus on domain authorization.
- **Google Zanzibar (ReBAC at planet scale).** Google built Zanzibar to serve billions of fine-grained ACL checks per second across Google Drive, YouTube, Calendar, and Cloud. Its graph-based tuple model (`doc:123#viewer@user:alice`) inspired open-source systems like **SpiceDB**, **OpenFGA**, and **Ory Keto**.
- **GitHub and Stripe (Fine-grained tokens + scoped OAuth).** Both platforms evolved from broad API keys to **fine-grained, short-lived, least-privilege tokens** scoped to specific repositories or resources, paired with webhook signature verification and automatic secret scanning to revoke leaked keys within seconds.
- **Slack and B2B SaaS (BFF pattern for SPAs).** To avoid storing OAuth access tokens in browser `localStorage` (where any XSS bug steals them), many modern web apps use the **Backend-for-Frontend (BFF)** pattern: the browser holds only a `Secure`, `HttpOnly`, `SameSite` session cookie to the BFF, while the BFF securely stores OAuth/JWT tokens server-side and attaches them to downstream API calls.

## Trade-offs

| Dimension          | Server-side sessions (Redis)    | Stateless JWTs + refresh tokens           |
| ------------------ | ------------------------------- | ----------------------------------------- |
| Where state lives  | Server (Redis / DB)             | Access token is stateless; refresh in DB  |
| Per-request verify | Network lookup (~0.5–1 ms)      | Local crypto signature check (~0.05 ms)   |
| Revocation         | Instant (delete session key)    | Delayed until `exp` (5–15 min) or deny-list |
| Payload size       | Tiny opaque cookie (~32 bytes)  | Larger (~300–1,000+ bytes per request)    |
| Cross-service use  | Hard across separate domains    | Native across APIs, mobile, microservices |
| Best fit           | Classic browser web apps / BFF  | Mobile apps, public APIs, microservices   |

- **Don't build your own crypto or auth protocol.** Use proven libraries and standards (Argon2id/bcrypt for passwords, OIDC/OAuth 2.0 with PKCE, well-audited JWT libraries that enforce an explicit algorithm allow-list).
- **Never store tokens in `localStorage` for sensitive web apps.** Any third-party script or XSS vulnerability can exfiltrate `localStorage`. Prefer `HttpOnly`, `Secure`, `SameSite` cookies (via sessions or the BFF pattern).
- **Split authn from authz cleanly.** Centralize authentication at the gateway/IdP, but keep object-level authorization close to the data in each service. <Src id="owasp-top10" />

## Interview tips

- **Define authn vs. authz in one crisp sentence** at the start: authn proves identity (gateway/IdP), authz checks permissions on every action and specific object (service layer).
- **Pick the right mechanism for the client:** Redis-backed `HttpOnly` sessions (or BFF) for a classic web app; short-lived asymmetric JWTs (5–15 min) + rotating refresh tokens for mobile apps and microservices — and **always explain how revocation works**.
- **Distinguish OAuth 2.0 from OIDC** cleanly: OAuth 2.0 is delegated authorization (access tokens + scopes, plus PKCE for public clients); OIDC adds authentication on top (ID token for "Sign in with...").
- **Proactively mention defense in depth:** `401` vs. `403`, rate limiting `/login` against brute force, object-level ownership checks (preventing BOLA/IDOR), and mTLS or `client_credentials` for service-to-service auth.

**Common mistakes:**

- **Issuing 30-day stateless JWTs** with no revocation strategy.
- **Putting sensitive PII or secrets in a JWT payload** assuming signing means encryption.
- **Using OAuth 2.0 alone for login** instead of OpenID Connect (confusing an access token with proof of identity).
- **Forgetting object-level authorization** (checking `role == 'user'` but never checking whether the user owns the requested record).

## Common follow-up questions

### Why shouldn't you store a JWT in browser `localStorage`?

<FollowUpProbe>

`localStorage` is readable by any JavaScript running on the page. If your site suffers a single <Term id="xss">XSS</Term> vulnerability — or loads a compromised npm package or analytics script — an attacker can run `localStorage.getItem('token')` and exfiltrate the user's credential silently. Storing a session ID (or token via a Backend-for-Frontend) inside an **`HttpOnly`, `Secure`, `SameSite=Lax` cookie** makes the credential invisible to JavaScript while protecting against CSRF.

</FollowUpProbe>

### Why do public clients (SPAs and mobile apps) need PKCE in OAuth 2.0?

<FollowUpProbe>

A server-side web app can safely store a `client_secret` on its back end to prove its identity when swapping the authorization code for an access token. A mobile app or SPA cannot keep a secret — anyone can decompile the binary or inspect the JS bundle. **PKCE** replaces that static secret with a dynamic per-login secret: the app generates a random `code_verifier`, sends its SHA-256 hash (`code_challenge`) in the initial redirect, and proves possession of the original `code_verifier` during the token swap. Even if a malicious app intercepts the redirect code, it cannot redeem it.

</FollowUpProbe>

### When should you choose asymmetric (RS256/ES256) vs. symmetric (HS256) signing for JWTs?

<FollowUpProbe>

With **HS256** (symmetric HMAC), the exact same shared secret both _signs_ and _verifies_ tokens. If 20 microservices share that secret to verify tokens, a compromise in **any** single service lets an attacker forge valid admin tokens for the entire platform! With **RS256 or ES256** (asymmetric public-key cryptography), **only** the auth server holds the private signing key; every other service fetches the public key from `/.well-known/jwks.json` to verify signatures and can never mint tokens. Use HS256 only when the exact same single service both issues and verifies the token.

</FollowUpProbe>

### How do microservices authenticate to each other when there is no end user?

<FollowUpProbe>

Machine-to-machine (M2M) calls use either **mutual TLS (mTLS)** — where both client and server present short-lived X.509 certificates automatically rotated by a service mesh or SPIFFE/SPIRE — or the **OAuth 2.0 Client Credentials flow**, where Service A authenticates to the auth server with its own credentials and receives a short-lived, narrowly scoped access token (`scope: write:ledger`) to call Service B. Both enforce least privilege without relying on fragile static API keys.

</FollowUpProbe>

## Go deeper

- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html): authoritative checklist on session ID entropy, cookie flags (`Secure`, `HttpOnly`, `SameSite`), rotation, and expiration.
- [RFC 9700: Best Current Practice for OAuth 2.0 Security](https://datatracker.ietf.org/doc/html/rfc9700): the up-to-date IETF security guide covering PKCE, exact redirect URI matching, and why the legacy Implicit flow is deprecated.
- [Google Research: Zanzibar — Google's Consistent, Global Authorization System (USENIX ATC 2019)](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/): how Google models and serves billions of fine-grained relationship-based permission checks per second.
