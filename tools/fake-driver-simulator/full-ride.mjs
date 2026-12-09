// Scripted end-to-end verification of the full ride lifecycle over Socket.IO.
// Requires the backend running. Run: npm run full-ride
import {
  api,
  connect,
  login,
  once,
  onboardDriver,
  phone,
  saveStripeTestCard,
  wait,
} from './lib.mjs';

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
}

async function main() {
  // PICKUP / DROPOFF="lat,lng" override the default (Miami) points, e.g. to
  // stay inside the loaded map when geo runs on the local OSRM extract
  // (Pune: PICKUP=18.5204,73.8567 DROPOFF=18.5314,73.8446).
  const pt = (v, lat, lng) => {
    const [a, b] = (v ?? '').split(',').map(Number);
    return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : { lat, lng };
  };
  const pickup = pt(process.env.PICKUP, 25.7743, -80.1937);
  const dropoff = pt(process.env.DROPOFF, 25.7806, -80.2420);

  // --- Driver: login, onboard, connect, go online near the pickup ---
  const driver = await login(phone('90'));
  await onboardDriver(driver.token, 'economy');
  const dSock = await connect(driver.token);
  console.log('• driver connected');

  dSock.emit('driver:status', { status: 'online' });
  await wait(300);
  dSock.emit('driver:location', {
    lat: pickup.lat + 0.001,
    lng: pickup.lng + 0.001,
    heading: 90,
    speed: 0,
  });
  await wait(400);
  console.log('• driver online + broadcasting location');

  // --- Rider: login, connect ---
  // RIDER_PHONE runs the ride as an existing rider, e.g. one signed in on a
  // phone, to watch its push notifications arrive.
  const rider = await login(process.env.RIDER_PHONE || phone('91'));
  const rSock = await connect(rider.token);
  console.log('• rider connected');

  // Arm listeners before requesting.
  const matchingP = once(rSock, 'trip:matching');
  const offerP = once(dSock, 'trip:offer');
  const acceptedP = once(rSock, 'trip:accepted');

  // Optionally exercise the cash-settlement path (PAYMENT_MODE=cash).
  // Against the dev stack with real Stripe keys a fresh rider has no card, so
  // run it there with PAYMENT_MODE=cash (card needs a saved card).
  const paymentMode = process.env.PAYMENT_MODE === 'cash' ? 'cash' : 'card';
  // With real Stripe test keys, save Stripe's test card first (STRIPE_SECRET_KEY
  // set) so the card path is exercised end to end against Stripe.
  if (paymentMode === 'card' && process.env.STRIPE_SECRET_KEY) {
    const cards = await saveStripeTestCard(rider.token);
    console.log(`• rider saved Stripe test card (${cards.length ?? '?'} card(s))`);
  }
  const trip = await api('/trips', {
    method: 'POST',
    token: rider.token,
    body: {
      pickupLat: pickup.lat,
      pickupLng: pickup.lng,
      dropoffLat: dropoff.lat,
      dropoffLng: dropoff.lng,
      tier: 'economy',
      pickupAddr: 'Indiranagar',
      dropoffAddr: 'MG Road',
      paymentMode,
    },
  });
  assert(trip.status === 'requested', 'trip created in requested');
  assert(trip.paymentMode === paymentMode, `trip paymentMode is ${paymentMode}`);
  console.log(`• trip created ${trip.id} (${trip.status}, ${paymentMode})`);

  await matchingP;
  console.log('• rider ← trip:matching');

  const offer = await offerP;
  assert(offer.tripId === trip.id, 'offer is for this trip');
  console.log(`• driver ← trip:offer  $${offer.fare} (${offer.expiresInSec}s)`);

  dSock.emit('trip:accept', { tripId: offer.tripId });
  const accepted = await acceptedP;
  assert(accepted.vehicle.plate, 'rider sees vehicle plate');
  // Pilot calling: the rider's "Call" button needs the driver's number, and
  // the driver's "Call rider" needs the rider's (real numbers in the pilot;
  // production masks them).
  assert(accepted.driver.phone === driver.user.phone, 'rider sees driver phone');
  const callView = await api(`/trips/${trip.id}`, { token: driver.token });
  assert(callView.rider?.phone === rider.user.phone, 'driver sees rider phone');
  console.log(`• call numbers  driver=${accepted.driver.phone} rider=${callView.rider.phone}`);
  console.log(
    `• rider ← trip:accepted  car=${accepted.vehicle.make} ${accepted.vehicle.model} plate=${accepted.vehicle.plate}`,
  );

  // --- In-trip chat: rider ↔ driver, both directions over WS ---
  const toDriverP = once(dSock, 'trip:message');
  rSock.emit('trip:message', { tripId: trip.id, text: 'Hi, at the black gate' });
  const toDriver = await toDriverP;
  assert(toDriver.text === 'Hi, at the black gate', 'driver receives rider message');
  const toRiderP = once(rSock, 'trip:message');
  dSock.emit('trip:message', { tripId: trip.id, text: 'On my way, 2 min' });
  const toRider = await toRiderP;
  assert(toRider.text === 'On my way, 2 min', 'rider receives driver message');
  console.log('• chat round-trip ok (rider↔driver)');

  // --- Driver drives to pickup; rider receives live location ---
  const locP = once(rSock, 'trip:driver_location');
  dSock.emit('driver:location', { lat: pickup.lat, lng: pickup.lng, heading: 90, speed: 12 });
  const loc = await locP;
  assert(loc.tripId === trip.id, 'driver_location tagged with tripId');
  console.log(`• rider ← trip:driver_location (${loc.lat}, ${loc.lng})`);

  // --- Arrived ---
  const arrivedP = once(rSock, 'trip:arrived');
  await api(`/trips/${trip.id}/arrived`, { method: 'POST', token: driver.token });
  await arrivedP;
  console.log('• rider ← trip:arrived');

  // --- Start with OTP (rider sees it; driver must not) ---
  const riderView = await api(`/trips/${trip.id}`, { token: rider.token });
  const driverView = await api(`/trips/${trip.id}`, { token: driver.token });
  assert(riderView.startOtp, 'rider sees start OTP');
  assert(driverView.startOtp === null, 'driver does NOT see start OTP');
  console.log(`• start OTP = ${riderView.startOtp} (hidden from driver ✓)`);

  const startedP = once(rSock, 'trip:started');
  await api(`/trips/${trip.id}/start`, {
    method: 'POST',
    token: driver.token,
    body: { otp: riderView.startOtp },
  });
  await startedP;
  console.log('• rider ← trip:started');

  // --- Complete ---
  // Reach the drop-off before completing: Complete ends the trip wherever the
  // car is, and short of the drop-off it is charged as a short trip (metered,
  // minimum-fare floor) rather than the normal clamped fare.
  dSock.emit('driver:location', { lat: dropoff.lat, lng: dropoff.lng, heading: 90, speed: 0 });
  await wait(400);
  const completedP = once(rSock, 'trip:completed');
  const receipt = await api(`/trips/${trip.id}/complete`, {
    method: 'POST',
    token: driver.token,
  });
  await completedP;
  console.log(`• rider ← trip:completed  $${receipt.fareFinal}`);
  assert(receipt.paymentMode === paymentMode, `receipt paymentMode ${paymentMode}`);

  const final = await api(`/trips/${trip.id}`, { token: rider.token });
  assert(final.status === 'completed', 'final status completed');

  // --- Payment: capture split (20% platform fee, 80% driver payout) ---
  assert(receipt.fareFinal > 0, 'receipt has a positive fare');
  // Whole-unit markets (INR, UZS) pay the driver whole rupees / som and the
  // platform takes the remainder; elsewhere the split keeps cents.
  const wholeUnits = ['INR', 'UZS'].includes(String(final.currency).toUpperCase());
  const roundFare = (n) => (wholeUnits ? Math.round(n) : Math.round(n * 100) / 100);
  const expectedPayout = roundFare(receipt.fareFinal * 0.8);
  const expectedFee = Math.round((receipt.fareFinal - expectedPayout) * 100) / 100;
  assert(
    receipt.platformFee === expectedFee,
    `platform fee ${receipt.platformFee} === ${expectedFee}`,
  );
  assert(
    receipt.driverPayout === expectedPayout,
    `driver payout ${receipt.driverPayout} === ${expectedPayout}`,
  );
  console.log(
    `• payment split  fare=$${receipt.fareFinal}  fee=$${receipt.platformFee}  payout=$${receipt.driverPayout}`,
  );

  // Receipt endpoint should report the captured ride payment.
  const receiptDoc = await api(`/payments/${trip.id}/receipt`, {
    token: rider.token,
  });
  assert(receiptDoc.payment, 'receipt has a payment record');
  // Card rides are captured through the provider; cash rides are collected in
  // person (no provider charge), so their payment settles as `collected`.
  const expectedStatus = paymentMode === 'cash' ? 'collected' : 'captured';
  assert(
    receiptDoc.payment.status === expectedStatus,
    `payment ${expectedStatus} (${paymentMode})`,
  );
  assert(receiptDoc.payment.method === paymentMode, `payment method ${paymentMode}`);
  assert(receiptDoc.payment.kind === 'ride', 'payment kind is ride');
  console.log(
    `• receipt  status=${receiptDoc.payment.status}  method=${receiptDoc.payment.method}  kind=${receiptDoc.payment.kind}`,
  );

  // --- Tip: goes 100% to the driver payout ---
  // TIP overrides the amount: on a US Stripe account an INR card charge must be
  // worth at least US$0.50 (~₹45), so real-Stripe runs use TIP=50.
  const tipAmount = Number(process.env.TIP ?? 25);
  const tipRes = await api(`/payments/${trip.id}/tip`, {
    method: 'POST',
    token: rider.token,
    body: { amount: tipAmount },
  });
  assert(tipRes.tip === tipAmount, 'tip recorded');
  assert(
    tipRes.driverPayout === Math.round((expectedPayout + tipAmount) * 100) / 100,
    'tip added fully to driver payout',
  );
  console.log(`• tip $${tipAmount} → driver payout now $${tipRes.driverPayout}`);

  // --- Two-way ratings ---
  const rated = await api(`/trips/${trip.id}/rating`, {
    method: 'POST',
    token: rider.token,
    body: { stars: 5, comment: 'Smooth ride', tags: ['clean_car'] },
  });
  assert(rated.toUser === driver.user.id, 'rider rated the driver');
  console.log(`• rider → driver rating ${rated.stars}★`);

  const ratedBack = await api(`/trips/${trip.id}/rating`, {
    method: 'POST',
    token: driver.token,
    body: { stars: 4 },
  });
  assert(ratedBack.toUser === rider.user.id, 'driver rated the rider');
  console.log(`• driver → rider rating ${ratedBack.stars}★`);

  // Driver's stored average should reflect the 5★ (from default 5.00/0 → 5.00/1).
  const myRating = await api(`/trips/${trip.id}/rating`, { token: rider.token });
  assert(myRating && myRating.stars === 5, "rider's rating persisted");

  // Verify the driver returned to earnings.
  const earnings = await api('/drivers/me/earnings?range=today', {
    token: driver.token,
  });
  assert(earnings.trips >= 1, 'driver earnings reflect the trip');

  // --- Payout ledger + withdrawal (B1) ---
  const bal = await api('/drivers/balance', { token: driver.token });
  // The balance the refund below is measured against.
  let preRefundBalance = bal.balance;
  if (paymentMode === 'cash') {
    // Cash: the driver keeps the fare and the tip in hand and owes the
    // platform its commission, so the balance is exactly minus that fee.
    assert(
      Math.abs(bal.balance + receipt.platformFee) < 0.01,
      `cash ledger balance $${bal.balance} === -commission $${receipt.platformFee}`,
    );
    assert(
      bal.entries.some((e) => e.type === 'commission') &&
        !bal.entries.some((e) => e.type === 'tip'),
      'cash ledger has the commission owed and no tip credit',
    );
    console.log(`• ledger balance $${bal.balance} (commission owed on cash)`);
  } else {
    assert(bal.balance > 0, 'ledger balance is positive after a paid ride');
    // For a card ride, the ledger holds the net payout + the tip.
    const expectedLedger =
      Math.round((receipt.driverPayout + tipAmount) * 100) / 100;
    assert(
      Math.abs(bal.balance - expectedLedger) < 0.01,
      `ledger balance $${bal.balance} === payout+tip $${expectedLedger}`,
    );
    assert(
      bal.entries.some((e) => e.type === 'earning') &&
        bal.entries.some((e) => e.type === 'tip'),
      'ledger has earning + tip entries',
    );
    console.log(`• ledger balance $${bal.balance} (earning + tip)`);

    // Withdraw part of the balance; it debits and the new balance matches.
    const withdrawAmt = Math.floor(bal.balance / 2);
    const wd = await api('/drivers/balance/withdraw', {
      method: 'POST',
      token: driver.token,
      body: { amount: withdrawAmt },
    });
    assert(wd.withdrawn === withdrawAmt, 'withdrawal amount recorded');
    const afterBal = await api('/drivers/balance', { token: driver.token });
    assert(
      Math.abs(afterBal.balance - (bal.balance - withdrawAmt)) < 0.01,
      'balance debited by the withdrawal',
    );
    // Over-withdrawing the remaining balance is rejected.
    const over = await api('/drivers/balance/withdraw', {
      method: 'POST',
      token: driver.token,
      body: { amount: afterBal.balance + 1000 },
      expectError: true,
    });
    assert(over.status === 400, 'over-withdrawal rejected (400)');
    console.log(`• withdrew $${withdrawAmt}, balance now $${afterBal.balance}`);
    preRefundBalance = afterBal.balance;
  }

  // --- Notification inbox (C4): the ride milestones were persisted ---
  const inbox = await api('/me/notifications', { token: rider.token });
  assert(Array.isArray(inbox) && inbox.length > 0, 'rider inbox has milestones');
  assert(
    inbox.some((n) => n.data?.kind === 'completed'),
    'inbox contains the trip-completed notification',
  );
  const unread = await api('/me/notifications/unread-count', {
    token: rider.token,
  });
  assert(unread.unread > 0, 'inbox reports unread notifications');
  await api('/me/notifications/read-all', {
    method: 'POST',
    token: rider.token,
  });
  const unread2 = await api('/me/notifications/unread-count', {
    token: rider.token,
  });
  assert(unread2.unread === 0, 'mark-all-read cleared the unread count');
  console.log(`• inbox: ${inbox.length} milestones, unread cleared to 0`);

  // --- Admin refund (B2) ---
  const admin = await login('+19900000001');
  assert(admin.user.role === 'admin', 'admin login');

  // --- Admin live map (C1): the online driver shows up with coordinates ---
  const live = await api('/admin/live', { token: admin.token });
  const me = live.drivers.find((d) => d.driverId === driver.user.id);
  assert(me, 'live map lists the online driver');
  assert(
    typeof me.lat === 'number' && typeof me.lng === 'number',
    'live driver has coordinates',
  );
  console.log(
    `• live map: ${live.drivers.length} driver(s), ${live.trips.length} active trip(s)`,
  );
  const refundAmt = 5;
  const refund = await api(`/admin/payments/${trip.id}/refund`, {
    method: 'POST',
    token: admin.token,
    body: { amount: refundAmt, reason: 'e2e goodwill' },
  });
  assert(refund.refunded === refundAmt, 'refund amount recorded');
  assert(refund.status === 'partial', 'payment partially refunded');
  const rDoc = await api(`/payments/${trip.id}/receipt`, { token: rider.token });
  assert(
    rDoc.payment.refundedAmount === refundAmt,
    'receipt reflects the refunded amount',
  );
  // Driver's payout share of the refund (net of the 20% fee) is clawed back.
  const postRefundBal = await api('/drivers/balance', { token: driver.token });
  const expectedClawback = roundFare(refundAmt * 0.8);
  assert(
    Math.abs(preRefundBalance - postRefundBal.balance - expectedClawback) < 0.01,
    `refund clawed back $${expectedClawback} from the driver`,
  );
  console.log(
    `• admin refunded $${refundAmt} → payment ${refund.status}, driver clawback $${expectedClawback}`,
  );

  console.log(
    `\n✅ FULL RIDE OK — requested→matching→accepted→arrived→in_progress→completed` +
      `\n   payment captured (split $${receipt.platformFee}/$${receipt.driverPayout}), tip $${tipAmount}, two-way ratings recorded` +
      `\n   driver earnings today: $${earnings.total} over ${earnings.trips} trip(s)`,
  );

  // Clean up: take the driver out of the pool before disconnecting.
  dSock.emit('driver:status', { status: 'offline' });
  await wait(200);

  dSock.close();
  rSock.close();
  process.exit(0);
}

main().catch((e) => {
  console.error('❌ FAILED:', e.message);
  process.exit(1);
});
