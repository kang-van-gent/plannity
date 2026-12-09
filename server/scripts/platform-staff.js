// Platform staff provisioning (01-super-admin-panel.md §2). The ONLY way to create the first
// staff member; later ones can also be granted by a super admin in /admin/staff. Every change is
// written to the append-only admin audit as "cli:<operator>". No passwords are created here: the
// person signs in with their normal Plannity account, then sets up an authenticator app at /admin.
//
//   cd server && node scripts/platform-staff.js list
//   cd server && node scripts/platform-staff.js grant  <email> <ROLE> --operator <your-name>
//   cd server && node scripts/platform-staff.js revoke <email>        --operator <your-name>
//   cd server && node scripts/platform-staff.js reset-mfa <email>     --operator <your-name>
//
// ROLE: SUPER_ADMIN | MODERATOR | SUPPORT | FINANCE_REVIEWER | GROWTH_MANAGER
// The account must exist and have a confirmed email. Revoking the last active super admin is refused.
'use strict';

const { createStrapi, compileStrapi } = require('@strapi/strapi');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : null;
}

async function main() {
  const [cmd, email, role] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--operator');
  if (!['list', 'grant', 'revoke', 'reset-mfa'].includes(cmd)) {
    console.error('Usage: node scripts/platform-staff.js list | grant <email> <ROLE> | revoke <email> | reset-mfa <email>  --operator <name>');
    process.exit(64);
  }
  const operator = arg('--operator') || process.env.USER || 'unknown';
  if (cmd !== 'list' && !/^[\w.-]{2,40}$/.test(operator)) { console.error('Give --operator <your-name> (letters, digits, . _ -)'); process.exit(64); }

  const strapi = await createStrapi(await compileStrapi()).load();
  strapi.log.level = 'warn';
  try {
    const { createAdmin } = require('../src/platform/admin');
    const admin = createAdmin(strapi);
    if (cmd === 'list') {
      const rows = await admin.listStaff();
      if (!rows.length) console.log('No platform staff yet.');
      for (const s of rows) console.log(`${String(s.userId).padEnd(6)} ${s.name.padEnd(24)} ${s.roleKey.padEnd(17)} ${s.status.padEnd(8)} MFA:${s.mfa ? 'on ' : 'off'} ${s.emailMasked ?? ''}`);
      return;
    }
    const user = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { email: String(email ?? '').toLowerCase() }, select: ['id', 'email'] });
    if (!user) throw new Error(`No account with that email`);
    const who = { cli: operator, user: { id: 0 }, staff: null };
    const input = cmd === 'grant' ? { roleKey: String(role ?? '').toUpperCase() } : cmd === 'revoke' ? { revoke: true } : { resetMfa: true };
    const r = await admin.setStaffRole(who, user.id, { ...input, reasonCode: `CLI_${cmd.toUpperCase().replace('-', '_')}`, reason: `via CLI by ${operator}` });
    console.log(`${cmd}: user ${r.userId} → ${r.roleKey} (${r.status})`);
    if (cmd !== 'list') console.log('Their console sessions were signed out. Next: they open /admin and set up an authenticator app.');
  } catch (e) {
    console.error(`Failed: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await strapi.destroy();
  }
}

main();
