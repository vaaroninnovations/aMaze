# Deploying aMaze

aMaze has two parts:

- **Web app:** static files built with Vite. The `Dockerfile` builds them and serves them with an unprivileged nginx on port 8080.
- **Projects and trials service (`api/`):** a Fastify service on port 8090 with its own PostgreSQL database.

```bash
docker build -t amaze .
```
```bash
docker build -t amaze-api api
```

Put a reverse proxy with HTTPS in front of them: send `/api/*` to `api:8090` and everything else to the web app.

The web app in this repository has no sign-in service of its own, and `api/` accepts only requests that carry a signed session from an identity provider (see `api/src/auth.ts` and `api/src/index.ts` for its settings). Connect one before putting aMaze on the internet.
