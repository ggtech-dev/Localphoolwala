# Shared by the LocalPhoolwala marketplace server blocks (main nginx, /opt/platform/nginx/conf.d).
# Named .inc so nginx loads it only where a .conf file includes it.
ssl_protocols TLSv1.2 TLSv1.3;
client_max_body_size 8m;
resolver 127.0.0.11 valid=10s ipv6=off;

location / {
    proxy_pass $pw_web;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
}
