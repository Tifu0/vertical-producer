# Publishing with the PC off

Optional. Without it, `vs publish run` publishes everything from the PC ([specs §2](../../docs/specs.md#2-the-four-planes)). Everything here fits in the free plan, but R2 usually asks for a card.

Germán runs these commands himself, from this folder, because they use his Cloudflare account:

```bash
npx wrangler@4.177.0 login
npx wrangler@4.177.0 d1 create vertical-publisher              # write its database_id in wrangler.jsonc
npx wrangler@4.177.0 d1 migrations apply DB --remote
npx wrangler@4.177.0 r2 bucket create vertical-publisher
npx wrangler@4.177.0 r2 bucket lifecycle add vertical-publisher expire --expire-days 7
npx wrangler@4.177.0 deploy                                    # prints the address of the Worker
```

Then, from the root of the project:

1. Create an API token in the Cloudflare panel, with permission to edit only D1 and R2.
2. `pnpm vs cloud connect --account <id> --database <id> --worker <address> --bucket vertical-publisher`. It asks for that token, checks that everything answers and moves the accounts and the queue.
3. `pnpm vs cloud secrets`. Repeat it after `vs keys rotate`, or after connecting TikTok for the first time.

Without R2, leave out the bucket here and in `wrangler.jsonc`: the queue is in the cloud and the PC still publishes.

For TikTok to accept the address, its panel gives a code when verifying `https://<worker>/m/`. Save it with `npx wrangler@4.177.0 secret put TIKTOK_SITE_CODE`.

To try it without an account: `npx wrangler@4.177.0 dev --local --test-scheduled`.
