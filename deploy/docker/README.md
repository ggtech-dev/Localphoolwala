# LocalPhoolwala on a shared Docker server

For a server that already runs other apps with a shared **nginx** container (ports 80/443), a shared
**postgres** container and a **certbot** helper, on the Docker networks `proxy` and `db`.
LocalPhoolwala only adds its own things — it never stops or edits the other apps.

| Added | What |
|---|---|
| `localphoolwala-app` container | API + shop (localphoolwala.com) + admin (admin.localphoolwala.com), one image |
| database `localphoolwala`, user `localphoolwala` | inside the shared postgres container |
| `/opt/localphoolwala/uploads` | product photos (mounted into the container) |
| `localphoolwala.com.conf` | one new nginx site file (same pattern as the other apps) |
| certificate `localphoolwala.com` | issued by the existing certbot helper |

## Files

- `../../Dockerfile` — builds both web apps, then the API image that serves them (`WEB_DIST`).
- `compose.yml` — the app service; joins the existing `proxy` and `db` networks (external).
- `env.example` → copy to `.env` and fill in (database password, two JWT secrets).
- `localphoolwala.com.conf` — nginx site; copy into the nginx `conf.d` folder after the certificate exists.

## Update to a new version later

```bash
cd /opt/localphoolwala/app && git pull
cd deploy/docker && docker compose build && docker compose up -d
docker compose exec app npm run migrate      # applies new database changes, if any
```

Only the `localphoolwala-app` container is replaced; nginx and the other apps keep running.

## Useful

```bash
docker compose logs -f app                 # live logs
docker compose exec app npm run create-admin -- owner@email.com "Owner Name" owner "Strong-Password-123"
docker exec postgres pg_dump -U postgres -Fc localphoolwala > /opt/localphoolwala/backups/lp-$(date +%F).dump
```

## Second domain: localphoolwala.in

`localphoolwala.in.conf` sends localphoolwala.in and www.localphoolwala.in to https://localphoolwala.com (301),
so there is one shop and one address for Google. It has its own certificate (`localphoolwala.in`), issued with the
same certbot helper; copy the file into nginx `conf.d` only after that certificate exists.
