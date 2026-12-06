---
slug: security-basics
title: Security basics
section: security
upgraded: true
socratic: true
readFirst:
  - http-https-tls
  - api-design
sources:
  - id: primer-sec
    title: The System Design Primer, Security
    url: https://github.com/donnemartin/system-design-primer#security
    license: CC BY 4.0
    use: reworded
  - id: owasp-top10
    title: OWASP Top 10
    url: https://owasp.org/www-project-top-ten/
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-sqli
    title: OWASP Cheat Sheet Series, SQL Injection Prevention
    url: https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-pw
    title: OWASP Cheat Sheet Series, Password Storage
    url: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-xss
    title: OWASP Cheat Sheet Series, Cross Site Scripting Prevention
    url: https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-secrets
    title: OWASP Cheat Sheet Series, Secrets Management
    url: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: owasp-idor
    title: OWASP Cheat Sheet Series, Insecure Direct Object Reference Prevention
    url: https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-did
    title: Wikipedia, Defense in depth (computing)
    url: https://en.wikipedia.org/wiki/Defense_in_depth_(computing)
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-lp
    title: Wikipedia, Principle of least privilege
    url: https://en.wikipedia.org/wiki/Principle_of_least_privilege
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What does encryption in transit protect against?
    options:
      - Attackers who steal a copy of the database disk
      - Bugs in your code that leak data in responses
      - Users who guess another user's account ID
      - Someone reading or changing data on the network
    correct: 3
    explanation: TLS keeps traffic between client and server, and between services, private and intact.
  - prompt: What is the main defence against SQL injection?
    options:
      - Escaping quotes in user input by hand
      - Hiding database error messages from users
      - Parameterised queries that keep input as data
      - Moving the data to a NoSQL database instead
    correct: 2
    explanation: Bound parameters keep data and code separate; escaping by hand misses cases, and NoSQL stores have their own injection bugs.
  - prompt: How should passwords be stored?
    options:
      - Encrypted, with the key kept in a config file
      - Hashed with a slow, salted hash like Argon2id
      - Hashed once with SHA-256 plus a global salt
      - Encrypted, with the key kept in a KMS
    correct: 1
    explanation: Slow salted hashes make a stolen password table very expensive to crack; anything that can be decrypted can be leaked in plain text.
  - prompt: What does the principle of least privilege say?
    options:
      - Give each user and service only the access it needs
      - Give admins full access so incidents are faster to fix
      - Give each service its own database to own outright
      - Give users fewer features until they are verified
    correct: 0
    explanation: It limits the damage a compromised account or bug can do.
  - prompt: Where should API keys and database passwords live?
    options:
      - In a private git repository with limited access
      - In the container image, baked in at build time
      - In environment files committed next to the code
      - In a secrets manager, fetched at run time
    correct: 3
    explanation: Secrets in code or images leak through history, forks, caches and builds, and cannot be rotated without a redeploy.
  - prompt: A user changes `/invoices/1001` to `/invoices/1002` and sees someone else's invoice. What failed?
    options:
      - Authentication, because they were not logged in
      - Encryption, because the URL was sent in clear
      - Authorization, the per-object ownership check
      - Rate limiting, because they made two requests
    correct: 2
    explanation: The user was logged in; the server never checked that invoice 1002 belonged to them. This is an insecure direct object reference.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TransitVsRest from '#lib/diagrams/TransitVsRest.svelte';
</script>

Security is rarely the focus of a design interview, but a few basics should show up in every design, and the most common real breaches come from skipping them rather than from clever attacks.

## What it is

Security means keeping data **confidential**, **intact** and **available** to the right people. The System Design Primer lists the basics: encrypt in transit and at rest, sanitise all user input (and anything sent back to the user) to prevent XSS and SQL injection, use parameterised queries, and follow the **<Term id="least-privilege">principle of least privilege</Term>**. <Src id="primer-sec" />

The **OWASP Top 10** is a widely used list of the most critical web application risks. Broken access control sits at the top, followed by problems such as weak cryptography, injection and security misconfiguration. <Src id="owasp-top10" />

In a design, security is less a box on the diagram than a property of every arrow: who is allowed to call this, what can they see, and what happens if this component is compromised.

## How it works

### Encrypt in transit and at rest

**In transit.** Use HTTPS (<Term id="tls">TLS</Term>) for clients, and TLS or mutual TLS between internal services. Terminating TLS at the <Term id="load-balancer">load balancer</Term> and sending plain HTTP inside is common, but only safe if you really trust that network. <Src id="primer-sec" />

**At rest.** Encrypt databases, disks, backups and <Term id="object-storage">object storage</Term>, with keys held in a key management service (KMS) rather than next to the data. <Src id="primer-sec" />

<TransitVsRest />

Encryption at rest protects against a stolen disk or backup. It does nothing against an attacker who gets in through the application, because the application decrypts data for anyone it lets in. That is why access control matters more.

### Never trust input

- **<Term id="sql-injection">SQL injection</Term>**: use parameterised queries (prepared statements) so input is always data, never SQL. Validate input with an allow list as a second layer. <Src id="owasp-sqli" />
- **<Term id="xss">XSS</Term>**: escape output for its context (HTML, attribute, URL, JavaScript) and add a Content Security Policy so injected scripts cannot run. <Src id="owasp-xss" />

The rule underneath both: data from outside must never be interpreted as code, whether by the database, the browser or a shell.

### Access control on every request

<Term id="authentication">Authentication</Term> proves who the caller is; <Term id="authorization">authorization</Term> decides what they may do. Most breaches in the access-control category are authorization gaps: the user is genuinely logged in, but the server never checks that the record they asked for is theirs. <Src id="owasp-top10" />

<SocraticStep
	label="Find the hole"
	prompt="Your API gateway checks every request for a valid session token. Behind it, `GET /invoices/:id` loads the invoice by ID and returns it. A logged-in user changes the ID in the URL and downloads other customers' invoices. Which check is missing?"
	options={[
		'The gateway should reject tokens from other users',
		'The service must check this invoice belongs to the caller',
		'Invoice IDs should be encrypted in the URL instead'
	]}
	correct={1}
	nudge="The token is valid and belongs to a real, logged-in user. Who ever compared that user to the invoice's owner?"
	devilsAdvocate={{
		prompt: 'A teammate proposes random UUIDs instead of sequential IDs, and says that fixes it. Does it?',
		options: [
			'Yes; nobody can guess a random 128-bit ID',
			'No; IDs leak through links, logs and shares'
		],
		correct: 1,
		note: 'Unguessable IDs make enumeration harder, which is a fine extra layer, but an ID that leaks still opens the record. The ownership check is the fix.'
	}}
>

This is an **insecure direct object reference**. The gateway can only say who the caller is; it does not know who owns invoice 1002. Every service that loads a record by ID must check that the caller may see that specific record, for example `WHERE id = ? AND customer_id = ?`. <Src id="owasp-idor" />

</SocraticStep>

### Least privilege and secrets

Every user, service and process gets only the access it needs: read-only database users for read paths, narrow cloud IAM roles, no shared admin accounts. <Src id="wiki-lp" />

Keep keys and passwords out of code and images. Load them from a secrets manager at run time, give each service its own credentials, and rotate them. <Src id="owasp-secrets" />

### Store passwords properly

Never store passwords in plain text, encrypted, or with a fast hash such as SHA-256. Use a slow, salted, memory-hard hash such as Argon2id, or bcrypt, tuned so one hash takes a noticeable fraction of a second. <Src id="owasp-pw" /> A per-user salt stops attackers cracking every account with one precomputed table; slowness stops them guessing billions of passwords per second on GPUs.

### Defence in depth

Layer controls so one mistake is not a breach: firewalls and private subnets, <Term id="rate-limiting">rate limiting</Term> and a web application firewall at the edge, authentication at the gateway, authorization in every service, and audit logs. <Src id="wiki-did" />

Follow one request to see the layers. A call to `GET /invoices/1002` arrives over TLS at the edge, where a web application firewall drops known attack patterns and a rate limiter caps each client. The gateway rejects it unless the session token is valid. The invoice service runs in a private subnet that only the gateway can reach, loads the invoice with a parameterised query filtered by the caller's customer ID, and connects to the database with a user that can read only billing tables. Finally, an audit log records who read which invoice, without logging the token itself.

Any one of those layers can fail. A missed patch, a bad firewall rule or a forgotten ownership check is survivable when the next layer still holds.

## Worked example

Your login service hashes passwords with a bcrypt cost tuned so each hash takes about **100 ms of one CPU core**. At peak you expect **200 logins per second**.

<Checkpoint
	prompt="How many CPU cores does the login service need at peak just for password hashing?"
	answer={20}
	unit="cores"
	tolerance={0.1}
	nudge="Each core can do 1 ÷ 0.1 s hashes per second. How many of those cover 200 logins/s?"
	explanation="One core does 10 hashes/s, so 200 logins/s needs 200 ÷ 10 = 20 cores. Size the auth service for it, separately from cheap request handling."
/>

That cost is the point. An attacker who steals the table pays the same 100 ms per guess, per account, because each account has its own salt. Trying the 1,000 most common passwords against one account costs 100 CPU-seconds; against 1 million accounts, about 3 CPU-years. With unsalted SHA-256, a single GPU tries billions of guesses per second across every account at once.

Two consequences for the design:

1. **Rate limit login.** Without a limit, an attacker can make your servers do the hashing for them, and a flood of logins becomes a cheap way to burn your CPU. Limit per account and per IP.
2. **Keep hashing off the hot path.** Session tokens are checked on every request; passwords only at login. Never re-verify the password per request.

## In the real world

- **Equifax (2017)**: attackers exploited a known, already-patched vulnerability in a web framework that had not been updated, exposing data on roughly 147 million people. Patching and dependency updates are security work.
- **Leaked keys in repositories**: cloud keys pushed to public GitHub are found by automated scanners within minutes. Providers now scan for their own key formats and revoke them, and many companies block secrets with pre-commit hooks.
- **Capital One (2019)**: a misconfigured web application firewall let an attacker reach cloud metadata credentials whose permissions were far broader than needed, then list and copy storage buckets. Least privilege would have limited what those credentials could read.
- **Password storage upgrades**: sites that inherited fast hashes rehash each user's password with Argon2id or bcrypt at their next login, since that is the only time the plain password is available.

## Trade-offs

- **More layers mean more <Term id="latency">latency</Term> and cost**, such as mutual TLS on every internal hop; decide based on how sensitive the data is.
- **Strict least privilege** slows teams down at first but sharply limits the blast radius of a breach.
- **Slow password hashes** cost CPU at login; that is the point, but size the auth service for it and rate limit it.
- **Logging helps investigations** but must not capture passwords, tokens or personal data.
- **Central vs per-service authorization**: a gateway can check coarse rules (is this a logged-in admin?), but only the service that owns a record can check fine-grained ownership.

## Interview tips

- Say "TLS everywhere, encrypted at rest, keys in a KMS" once and move on unless asked.
- Put authentication at the API gateway and authorization checks in each service, including per-record ownership.
- Mention rate limiting on login and other sensitive endpoints.
- For payments or personal data, add audit logs, least privilege and data minimisation.

**Common mistakes:**

- Treating encryption at rest as protection against application-level attacks.
- Checking authentication but not per-object authorization.
- Storing passwords encrypted (reversible) instead of hashed.
- Putting secrets in environment files committed to the repository.

## Common follow-up questions

### Should internal service-to-service traffic be encrypted?

<FollowUpProbe>

Increasingly, yes. "Trusted internal network" assumes nobody ever gets a foothold inside, which breaches keep disproving. Mutual TLS encrypts traffic and lets each service prove its identity to the other. A service mesh makes it nearly free to adopt by handling certificates in sidecars. Whatever the network, authorization still matters: being inside the network should not imply permission.

</FollowUpProbe>

### How do you rotate a database password without downtime?

<FollowUpProbe>

Support two valid credentials at once. Create the new password (or a second database user), update the secrets manager, let services pick up the new value as they restart or refresh, confirm nothing still uses the old one, then revoke it. Secrets managers can automate this cycle for managed databases.

</FollowUpProbe>

### Where do you enforce authorization in a microservices system?

<FollowUpProbe>

In layers. The gateway rejects unauthenticated calls and enforces coarse rules such as roles. Each service enforces fine-grained rules on the data it owns, because only it knows who owns record 1002. Pass the caller's identity (for example a signed token) through every hop, so downstream services can check it rather than trusting whoever called them.

</FollowUpProbe>

### Why not just encrypt passwords with a key in a KMS?

<FollowUpProbe>

Because anything that can be decrypted will eventually be decrypted by the wrong person: through a compromised service that has decrypt rights, or a bug that logs the result. Hashing is one-way; you only need to check a guess, never to read the password back.

</FollowUpProbe>

## Go deeper

- [OWASP Top 10](https://owasp.org/www-project-top-ten/): the current list of the most critical web application risks.
- [OWASP Cheat Sheet Series, Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html): recommended algorithms and parameters.
- [OWASP Cheat Sheet Series, Insecure Direct Object Reference Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html): the most common access-control bug and how to prevent it.
- [OWASP Cheat Sheet Series, Secrets Management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html): storing, distributing and rotating credentials.
