FROM docker.io/n8nio/n8n:latest

USER root
COPY workflow/mysivi_ad_library_teardown.n8n.json /opt/workflow/workflow.json
COPY docker/entrypoint.sh /opt/entrypoint.sh
RUN chmod +x /opt/entrypoint.sh && chown -R node:node /opt/workflow
USER node

EXPOSE 5678
ENTRYPOINT ["tini", "--", "/opt/entrypoint.sh"]
