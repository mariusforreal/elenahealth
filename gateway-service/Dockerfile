FROM nginx:1.27-alpine AS base
# Only ${APP_DOMAIN} is substituted into the template; every NGINX $variable is left alone.
ENV NGINX_ENVSUBST_FILTER=APP_DOMAIN
COPY templates/ /etc/nginx/templates/
COPY snippets/ /etc/nginx/snippets/

# CI: render the template and validate the full NGINX configuration.
FROM base AS test
RUN APP_DOMAIN=example.test /docker-entrypoint.d/20-envsubst-on-templates.sh \
 && nginx -t \
 && grep -q "server_name example.test;" /etc/nginx/conf.d/default.conf

FROM base AS runtime
HEALTHCHECK --interval=10s --timeout=3s --retries=10 CMD wget -qO- http://127.0.0.1/health || exit 1
