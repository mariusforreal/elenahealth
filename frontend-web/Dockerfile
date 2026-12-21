FROM nginx:1.27-alpine AS base
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/

# CI: validate the NGINX config and make sure the app shell and its assets are present.
FROM base AS test
RUN nginx -t \
 && test -s /usr/share/nginx/html/index.html \
 && test -s /usr/share/nginx/html/app.js \
 && grep -q '<div id="app">' /usr/share/nginx/html/index.html

FROM base AS runtime
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=10 CMD wget -qO- http://127.0.0.1/healthz || exit 1
