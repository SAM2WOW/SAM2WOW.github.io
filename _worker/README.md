# Posting from a phone

`post.js` is a Cloudflare Worker (free plan). It shows a plain form that works
on an Asha 210, a Lumia and Android, and saves each post to this repository in
one commit. Photos lose their location and camera details on the way.

## Set up

1. GitHub > Settings > Developer settings > Fine-grained tokens > Generate new
   token. Repository access: only `SAM2WOW.github.io`. Permissions: Contents,
   Read and write.
2. Cloudflare > Workers & Pages > Create application > Hello World (not the
   GitHub import). Name it, deploy it.
3. Edit code: replace everything with `post.js`, then Deploy.
4. Settings > Variables and Secrets > Add, then Deploy:
   - `GITHUB_TOKEN` (Secret): the token from step 1
   - `KEYS` (Secret): one password per phone, 12 characters or more, no spaces:
     `asha=... lumia=... android=...`
   - `TIMEZONE` (Text): for the date on posts, like `Asia/Tokyo`
5. Settings > Domains & Routes > Add > Custom domain: `post.arxu.gay`. Open it
   on each phone, log in once, bookmark it.

Lost a phone? Change its password in `KEYS`; that logs out only that phone.
Changed `post.js` or drew new emoji? Repeat step 3.
