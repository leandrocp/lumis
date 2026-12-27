# Deploying

Build the image, then roll it out:

```bash
docker build -t handbook .
kubectl rollout restart deployment/handbook
```

The service reads its settings from YAML:

```yaml
port: 8080
workers: 4
log:
  level: info
```
