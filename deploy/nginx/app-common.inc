# Shared by every app server block in apps.conf
index index.html;

location /api/ {
    set $phoolwala_api http://phoolwala-api:6060;
    proxy_pass $phoolwala_api;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
    proxy_read_timeout 60s;
}
location /uploads/ {
    set $phoolwala_api http://phoolwala-api:6060;
    proxy_pass $phoolwala_api;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
}

# Built files have a hash in their name, so they can be cached for a year
location /assets/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
    try_files $uri =404;
}
# Always fetch fresh: the page, the service worker and the install manifest
location = /index.html          { add_header Cache-Control "no-cache"; }
location = /sw.js               { add_header Cache-Control "no-cache"; try_files $uri =404; }
location = /manifest.webmanifest { add_header Cache-Control "no-cache"; try_files $uri =404; }

# Every other path is a screen of the app
location / {
    try_files $uri $uri/ /index.html;
}
