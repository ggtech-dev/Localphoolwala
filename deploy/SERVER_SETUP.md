# Putting the marketplace on the Vultr server (Docker)

The server already runs a shared **nginx** (ports 80/443), a shared **postgres:18** and certbot, all in
`/opt/platform`. The marketplace adds two containers and one database. Nothing else is changed:
the old website (`localphoolwala-app`) and the other client's app keep running as they are.

| Piece | Name | Notes |
|---|---|---|
| API container | `phoolwala-api` | networks `db` (postgres) and its own |
| Apps container | `phoolwala-web` | nginx with the 5 built apps, ports 8101–8105, network `proxy` |
| Database | `phoolwala_market`, login `phoolwala_app` | inside the existing postgres container, schema `phoolwala` |
| Code | `/opt/localphoolwala/platform` | a clone of this repo |
| Photos | `/opt/localphoolwala/platform-data/uploads` | survives rebuilds |

| Address | App | Port |
|---|---|---|
| shop.localphoolwala.com | Shop owner | 8102 |
| agent.localphoolwala.com | Delivery partner | 8103 |
| superadmin.localphoolwala.com | Head office | 8105 |
| localphoolwala.com (stage 2) | Customer | 8101 |
| admin.localphoolwala.com (stage 2) | City admin | 8104 |

> ⚠️ **Never run `git pull` in `/opt/localphoolwala/app`.** That folder is the OLD website and it tracks
> this same repo, whose `main` is now the new platform. The old code is kept on the `old-website` branch.

All commands run as root on the server unless they say "on your Windows PC".

## 1. Get the code

```bash
git clone https://github.com/ggtech-dev/Localphoolwala /opt/localphoolwala/platform
mkdir -p /opt/localphoolwala/platform-data/uploads
```

## 2. Copy the database dump and photos (on your Windows PC, in PowerShell)

```powershell
scp D:\dump\localphoolwala\phoolwala_marketplace_20261217.dump root@65.20.92.164:/opt/platform/backups/
scp D:\dump\localphoolwala\phoolwala_uploads_20261217.tar.gz   root@65.20.92.164:/root/
```

## 3. Secrets file

Passwords are made on the server and written straight into the file; they are never shown.

```bash
cd /opt/localphoolwala/platform/deploy
cp .env.example .env && chmod 600 .env
sed -i "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -hex 24)|; s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 48)|" .env
grep -cE '^(DB_PASSWORD|JWT_SECRET)=.{40,}' .env      # must print 2
```

## 4. Database

```bash
cd /opt/localphoolwala/platform/deploy
set -a; . ./.env; set +a
docker exec -i postgres psql -U postgres -v ON_ERROR_STOP=1 -v pw="$DB_PASSWORD" <<'SQL'
CREATE ROLE phoolwala_app LOGIN PASSWORD :'pw';
CREATE DATABASE phoolwala_market OWNER phoolwala_app;
REVOKE CONNECT ON DATABASE phoolwala_market FROM PUBLIC;
SQL
docker exec postgres pg_restore -U postgres --role=phoolwala_app --no-owner --no-privileges \
  --exit-on-error -d phoolwala_market /backups/phoolwala_marketplace_20261217.dump
docker exec postgres psql -U postgres -d phoolwala_market -tAc \
  "SELECT (SELECT count(*) FROM phoolwala.shops) shops, (SELECT count(*) FROM phoolwala.products) products, (SELECT count(*) FROM phoolwala.schema_migrations) migrations"
```

The last line should show the shop, product and migration counts (19 migrations).

## 5. Photos

```bash
tar -xzf /root/phoolwala_uploads_20261217.tar.gz -C /opt/localphoolwala/platform-data/
chown -R 1000:1000 /opt/localphoolwala/platform-data/uploads
find /opt/localphoolwala/platform-data/uploads -type f | wc -l      # 3863
```

## 6. Build and start

The first build takes about 5–10 minutes (the server builds the five apps one by one).

```bash
cd /opt/localphoolwala/platform/deploy
docker compose build api
# Phone alert keys: made once, kept forever (new keys = everyone turns alerts on again)
sed -i '/^VAPID_PUBLIC_KEY=$/d; /^VAPID_PRIVATE_KEY=$/d' .env
docker compose run --rm --no-deps api node -e "const k=require('web-push').generateVAPIDKeys();console.log('VAPID_PUBLIC_KEY='+k.publicKey+'\nVAPID_PRIVATE_KEY='+k.privateKey)" >> .env
grep -c '^VAPID_P' .env                                   # must print 2
docker compose up -d --build
docker compose ps
docker compose exec api node scripts/migrate.js           # "Database is up to date"
docker exec phoolwala-web wget -qO- http://127.0.0.1:8102/api/health; echo
```

## 7. HTTPS certificate

```bash
cd /opt/platform
docker compose run --rm certbot certonly --webroot -w /var/www/certbot --cert-name phoolwala-apps \
  -d shop.localphoolwala.com -d agent.localphoolwala.com -d superadmin.localphoolwala.com \
  --non-interactive --agree-tos --keep-until-expiring
ls certbot/conf/live/phoolwala-apps
```

Renewal: the server's `/etc/cron.d/certbot-renew` runs `renew-certs.sh`, which renews every certificate.

## 8. Switch the three addresses on

```bash
cp /opt/localphoolwala/platform/deploy/nginx/server/phoolwala-proxy.inc \
   /opt/localphoolwala/platform/deploy/nginx/server/phoolwala-apps.conf /opt/platform/nginx/conf.d/
docker exec nginx nginx -t && docker exec nginx nginx -s reload
for h in shop agent superadmin; do curl -s -o /dev/null -w "$h %{http_code}\n" https://$h.localphoolwala.com/; done
```

All three should print `200`. If `nginx -t` fails, nginx keeps the old setup running: remove the two copied files
and share the error.

## 9. Before real use

- The head office and city admin still use the **local test passwords**. Sign in and change them
  (Settings → Change password). Head office can reset a city admin's password from Admins.
- Test shops end in "(Test)". The city admin removes them (Shops → Remove test account) once real shops join.
- Add `phoolwala_market` to `/opt/platform/backup.sh` so it is backed up with the other databases.

## Optional: try the new customer site and city admin first

Add DNS A records `new` and `newadmin` → 65.20.92.164, then:

```bash
cd /opt/platform
docker compose run --rm certbot certonly --webroot -w /var/www/certbot --cert-name phoolwala-preview \
  -d new.localphoolwala.com -d newadmin.localphoolwala.com --non-interactive --agree-tos --keep-until-expiring
cp /opt/localphoolwala/platform/deploy/nginx/server/phoolwala-preview.conf /opt/platform/nginx/conf.d/
docker exec nginx nginx -t && docker exec nginx nginx -s reload
```

## Stage 2: retire the old website

```bash
cd /opt/platform/nginx/conf.d
mv localphoolwala.com.conf /opt/platform/localphoolwala.com.conf.old-site     # keep a copy to switch back
cp /opt/localphoolwala/platform/deploy/nginx/server/localphoolwala.com.after-switch.conf localphoolwala.com.conf
rm -f phoolwala-preview.conf
docker exec nginx nginx -t && docker exec nginx nginx -s reload
```

To switch back: copy `/opt/platform/localphoolwala.com.conf.old-site` back to `localphoolwala.com.conf` and reload.
Stop the old container only when everyone is happy: `cd /opt/localphoolwala/app/deploy/docker && docker compose down`.

## Updating later

```bash
cd /opt/localphoolwala/platform && git pull
cd deploy && docker compose up -d --build
docker compose exec api node scripts/migrate.js
```

Never run the load test, demo reset or `db:clear-test` on the server.
