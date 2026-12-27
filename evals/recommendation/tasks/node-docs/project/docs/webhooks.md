# Webhooks

Check the signature before you trust the body:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(body, signature, secret) {
  const expected = createHmac("sha256", secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
```

Store each delivery once:

```sql
INSERT INTO deliveries (id, payload) VALUES ($1, $2)
ON CONFLICT (id) DO NOTHING;
```
