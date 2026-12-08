/**
 * Set up a sending domain for Chuckfest email, end to end:
 *   1. adds the domain in Resend (or finds it if it is already there),
 *   2. adds the DNS records Resend asks for to the domain's Vercel DNS,
 *   3. asks Resend to verify, and waits until it is verified,
 *   4. sets RESEND_FROM_EMAIL in the Vercel project's Production environment.
 *
 * Needs a Resend API key with FULL access (the app's own key can only send):
 * create one at https://resend.com/api-keys and pass it for this run only.
 *
 *   RESEND_ADMIN_KEY=re_... npx tsx scripts/setup-email-domain.ts suckitdolphin.app "Chuckfest <trip@suckitdolphin.app>"
 *
 * The domain must use Vercel nameservers and the Vercel CLI must be logged in.
 * Safe to re-run: existing records are left alone. Redeploy afterwards so the app
 * picks up the new sender (the script prints the command).
 */
import { execFileSync } from 'node:child_process'

type DnsRecord = { record: string; name: string; type: string; value: string; priority?: number; status?: string }
type Domain = { id: string; name: string; status: string; records?: DnsRecord[] }

const [domain, from] = process.argv.slice(2)
const key = process.env.RESEND_ADMIN_KEY

async function resend<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`https://api.resend.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...init?.headers },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Resend ${path}: ${res.status} ${JSON.stringify(body)}`)
  return body as T
}

const vercel = (args: string[], input?: string) => execFileSync('vercel', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] })

async function main() {
  if (!domain || !from || !key) {
    throw new Error('Usage: RESEND_ADMIN_KEY=re_... npx tsx scripts/setup-email-domain.ts <domain> "Name <address@domain>"')
  }
  if (!from.includes(`@${domain}`)) throw new Error(`The sender ${from} is not on ${domain}`)

  const { data: all } = await resend<{ data: Domain[] }>('/domains')
  let found = all.find((d) => d.name === domain)
  if (!found) {
    found = await resend<Domain>('/domains', { method: 'POST', body: JSON.stringify({ name: domain }) })
    console.log(`Added ${domain} in Resend`)
  }
  let details = await resend<Domain>(`/domains/${found.id}`)

  const existing = vercel(['dns', 'ls', domain])
  for (const r of details.records ?? []) {
    // Resend gives names relative to the domain ("send", "resend._domainkey").
    if (existing.includes(r.value.slice(0, 40))) {
      console.log(`DNS already has ${r.type} ${r.name}`)
      continue
    }
    const args = ['dns', 'add', domain, r.name, r.type, r.value]
    if (r.type === 'MX') args.push(String(r.priority ?? 10))
    vercel(args)
    console.log(`Added DNS ${r.type} ${r.name}`)
  }
  if (!existing.includes('v=DMARC1')) {
    vercel(['dns', 'add', domain, '_dmarc', 'TXT', 'v=DMARC1; p=none;'])
    console.log('Added DNS TXT _dmarc')
  }

  await resend(`/domains/${found.id}/verify`, { method: 'POST' })
  for (let i = 0; i < 30 && details.status !== 'verified'; i++) {
    await new Promise((r) => setTimeout(r, 20_000))
    details = await resend<Domain>(`/domains/${found.id}`)
    console.log(`Resend status: ${details.status}`)
  }
  if (details.status !== 'verified') {
    throw new Error('Resend has not verified the domain yet. DNS can take up to an hour; run this again later. Nothing was changed in Vercel.')
  }

  try {
    vercel(['env', 'rm', 'RESEND_FROM_EMAIL', 'production', '--yes'])
  } catch {
    // Not set yet.
  }
  vercel(['env', 'add', 'RESEND_FROM_EMAIL', 'production'], from)
  console.log(`Set RESEND_FROM_EMAIL to ${from} for Production.`)
  console.log('Now redeploy so the app uses it:  vercel redeploy $(vercel ls --environment production | grep -m1 -o "https://[^ ]*") --target production')
  console.log('Then check Admin → Messages: the Sender line should show the new address.')
}

main().catch((err) => {
  console.error(err.message ?? err)
  process.exit(1)
})
