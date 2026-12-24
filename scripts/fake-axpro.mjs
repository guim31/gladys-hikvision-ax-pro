// -----------------------------------------------------------------------------
// The fake AX PRO of the tests (test/helpers/fake-axpro.js), alone, for the
// container tests: `node scripts/fake-axpro.mjs [port]`. User "admin",
// password FAKE_AXPRO_PASSWORD (default "Fake-Pass-123"). SIGUSR2 makes an
// intrusion on zone 0; SIGTERM stops it.
// -----------------------------------------------------------------------------

import { FAKE_PASSWORD, FakeAxPro } from '../test/helpers/fake-axpro.js';

const fake = new FakeAxPro({ password: process.env.FAKE_AXPRO_PASSWORD ?? FAKE_PASSWORD });
const host = await fake.listen(Number(process.argv[2] ?? 8080), '0.0.0.0');
console.log(`Fake AX PRO listening on ${host}`);
process.on('SIGUSR2', () => {
  fake.intrusion(0);
  console.log('Intrusion on zone 0');
});
process.on('SIGTERM', () => fake.close().then(() => process.exit(0)));
