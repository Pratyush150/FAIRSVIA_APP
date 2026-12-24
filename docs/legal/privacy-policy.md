# FAIRSVIA Privacy Policy

> **DRAFT, published 2026-12-24 at /api/v1/public/{privacy,terms} for the Play
> upload (owner's call); still needs counsel review.** Rewritten 2026-12-15 for
> the United States launch from what the FAIRSVIA apps and backend actually
> collect and send (checked against the code and data model, not a template).
> Not legal advice. Before publishing:
> - have US counsel review it, in particular the state-privacy section, the
>   retention periods, and the driver background-check text (FCRA);
> - set the effective date, publish it at a public https URL, and put that
>   URL in `PRIVACY_URL` and in both Play Store listings;
> - keep it true: two statements below depend on production settings that
>   are **not on yet** (2026-12-15), and must be either switched on or
>   removed before launch:
>   1. text messages (SOS alerts to emergency contacts, start code to a
>      passenger booked by someone else) need a real SMS provider;
>      production runs the mock one today, so no text is sent;
>   2. driver background checks need Checkr configured (`CHECKR_API_KEY`);
>      production uses the mock today.
>
> Every statement must stay true of the product. If a feature changes what is
> collected or who receives it, update this document in the same change.

**Effective date:** [EFFECTIVE DATE]

This policy explains what personal information FAIRSVIA collects when you use
the FAIRSVIA Rider app, the FAIRSVIA Driver app or our web pages, why we
collect it, who we share it with, how long we keep it, and the choices and
rights you have.

**Who we are.** FAIRSVIA is operated by STG FREIGHT SERVICES INC, doing
business as Pelican Containers, 1111 Kane Concourse, Suite 518, Bay Harbor
Islands, FL 33154, United States ("FAIRSVIA", "we", "us"). Questions about
this policy or your information: **support@ridevela.com**.

**In short (the same facts as our Google Play "Data safety" entry).**
We collect your email address, name, phone number (drivers; optional for
riders), precise location (riders while the app is in use; drivers while
online, also in the background), trip and payment history, in-app messages,
ratings, support and safety reports, and crash and device diagnostics. We use
them to run rides, payments, safety and support. We do not sell your data or
use it for advertising. All data is encrypted in transit. You can delete your
account and its personal data in the app or on the web (section 5).

FAIRSVIA is offered in the United States. It is not intended for people under
18, and we do not knowingly collect information from children (see section 8).

---

## 1. What we collect

### Everyone who signs in

| Information | When | Why |
|---|---|---|
| Email address | Sign-up and every sign-in | Your account identity. We email you a one-time sign-in code; there is no password |
| Name and profile photo (if you add one) | Your profile | Shown to the other person on your trip; on receipts. You choose what name to enter |
| Mobile number | Drivers: required. Riders: optional | So the other person on your trip can call you during that trip (see section 3) |
| Saved places (for example home, work) | When you save one | Faster booking |
| Ratings you give and receive, and any comment | After a trip | Service quality and safety |
| In-trip chat messages | During a trip | Letting rider and driver coordinate the pickup |
| Support requests and messages | When you contact support | Answering you |
| Safety reports and SOS events, with your location at the time | When you use the safety tools | Getting you help and reviewing what happened |
| Emergency contacts (name and mobile number) | When you add them | Alerting them if you press SOS |
| Push-notification token | When you allow notifications | Trip and account updates on your phone |
| Technical information: IP address, device and app version, crash and error reports | When you use the service | Security, rate limiting, fixing faults |

### Riders

| Information | Why |
|---|---|
| Pickup, drop-off and any stops; scheduled ride times | To price, dispatch and complete the trip |
| Your device location while you are booking and during your trip (only while the app is in use) | Finding your pickup, showing nearby cars and your trip's progress |
| Trip history: route, times, fare, tip, promo used | Receipts, support, disputes, safety |
| Payment cards (held by Stripe, see "Payments") | Paying for trips |
| Name and mobile number of a person you book a ride for | So the driver can find them, and to send them trip updates by text where text messaging is available |
| Favourite drivers | Offering your trip to them first when possible |

### Drivers

| Information | Why |
|---|---|
| Precise location while you are **online**, including while the app is in the background (an ongoing notification shows it is running). Never while you are offline | Matching you with nearby riders, showing your approach and trip to the rider, fare calculation, safety |
| Vehicle make, model, colour, plate number; driver's licence number | Shown to riders so they get in the right car; eligibility |
| Background-check status, only if we run a check (through our screening provider, and only with your separate consent). Until we offer checks, our team reviews eligibility instead | Eligibility to drive on FAIRSVIA |
| Offers received, accepted and declined; time online; trips; earnings, tips, fees and payouts | Paying you correctly; showing you your earnings and online time; incentives; safety limits on continuous driving |
| Payout account (opened and held by Stripe) | Sending you your earnings |

**Payments.** Card details are entered into, and held by, our payment
processor Stripe. FAIRSVIA never receives or stores your full card number; we
keep Stripe's reference, the card brand, expiry and last four digits. Drivers
give their identity and bank details for payouts to Stripe directly, through
Stripe's own onboarding pages; we receive only whether the payout account is
ready.

**Location.** Live positions are held in short-lived memory for matching and
the rider's live map; we do not keep a continuous history of where you have
been. Each trip's route and its pickup and drop-off are stored with the trip
record. The Rider app uses location only while it is in use. The Driver app
uses location while you are online, also in the background, and stops when you
go offline.

**Live trip sharing.** If you share your trip, the people you send the link to
can see your trip's live position, the car and the driver's first name until
the trip ends.

**What we do not collect.** We do not read your contacts (when you pick a
contact for an emergency contact or a passenger, only the one you pick is
sent), we do not use advertising identifiers, and we do not record audio or
video.

## 2. How we use it

- **To provide the service:** your account, booking, matching, navigation,
  pricing, payments, receipts, tips and payouts.
- **For safety:** driver eligibility checks, start codes, SOS and emergency
  contacts, trip sharing, ratings, investigating incidents and reports.
- **To keep the service secure:** fraud prevention, rate limiting, abuse
  detection, and an internal audit log of administrator actions.
- **To keep it working:** error and crash reports, performance data.
- **To contact you** about your trips, account, payments and safety. We do not
  send marketing email or texts.
- **To comply with law:** tax, payments and transport rules, and lawful
  requests from authorities.

We do not sell your personal information, and we do not share it for
cross-context behavioral advertising. We do not use it to make decisions that
produce legal or similarly significant effects about you by automated means
alone.

## 3. Who we share it with

- **The other person on your trip.** Riders see the driver's name (as the
  driver entered it on their profile), photo, rating, car, plate and live
  location. Drivers see the rider's name as entered on their profile, rating,
  pickup, stops and drop-off. During an active trip each of you
  can call the other on the mobile number on the account (the app opens your
  phone's dialler, so your number is visible to the person you call or who
  calls you); in-app chat does not show numbers. When you book for someone
  else, the driver sees that passenger's name and number.
- **People you choose to involve:** your emergency contacts if you press SOS
  and text alerts are switched on (they get a text with your location, the car
  and plate, and the trip's destination; until text alerts are on, the app
  tells you your contacts were not texted, and nothing is sent to them);
  people you send a trip-sharing link to.
- **Service providers** that process information for us, under contracts that
  limit their use of it:
  - **Stripe** (payments, saved cards, driver payout accounts);
  - **Google**: Firebase Cloud Messaging (push notifications) and Google Maps
    Platform (maps, routes, place search and addresses). Map and place requests
    from the apps go to Google, which handles them under its own privacy
    policy;
  - **our email delivery provider** (sign-in codes, receipts, account
    messages);
  - **our SMS provider**, once text messaging is switched on (texts to
    emergency contacts and to passengers booked by someone else);
  - **Checkr**, if we run driver background checks (only with the driver's
    separate consent and the disclosures the law requires);
  - **Sentry** (error monitoring), only while we have it switched on;
  - our hosting and infrastructure providers, including Cloudflare (network
    security and delivery).
- **Authorities and others when required:** to comply with law or legal
  process, to protect someone's safety, or to enforce our Terms.
- **A successor** if FAIRSVIA's business is merged, acquired or sold, under
  this policy.

Our providers may process information in the United States and other
countries. We use providers that protect it under their contracts with us.

## 4. How long we keep it

| Information | Kept for |
|---|---|
| Account information | While your account is open |
| In-trip chat messages | 24 hours from the first message of the trip, then deleted automatically |
| Live positions | Overwritten continuously; not kept as a history |
| Trip, payment, tip and payout records | As long as tax, payments and transport law require (generally up to 7 years); after account deletion they no longer carry your name or contact details |
| Support requests, safety reports and SOS events | As long as needed to resolve them and to meet legal and safety obligations |
| Error reports (when Sentry is on) | 90 days at the provider |
| Database backups | Up to about 6 months, then overwritten on rotation |

## 5. Deleting your account

You can delete your account in the app (**Account -> Delete account**) or on
the web without the app at
**https://api.fairsvia.com/api/v1/public/delete-account**, where you confirm with
a code sent to your email.

Deleting removes your name, email address, mobile number, photo, saved places,
saved cards (also deleted at Stripe), emergency contacts, notifications,
favourites and push-notification tokens, and for drivers the licence, plate and
vehicle details. Records of completed trips and payments are kept without your
name or contact details, because the law requires them (section 4); a driver's
payout account at Stripe is kept by Stripe under its own legal obligations. You
cannot delete during a ride, or as a driver while earnings are still waiting to
be withdrawn.

## 6. Your choices and rights

**Everyone.** You can update most of your information in the app, turn
notifications and location off in your phone's settings (booking and driving
need location), and delete your account at any time (section 5).

**Residents of states with privacy laws** (for example California, Colorado,
Connecticut, Virginia, Texas, Oregon and others). Depending on where you live,
you may have the right to:

- **know and access** the personal information we hold about you, and get a
  copy in a portable format;
- **correct** inaccurate information;
- **delete** your personal information;
- **opt out** of the sale of personal information, sharing for cross-context
  behavioral advertising, and profiling. We do none of these;
- **limit** the use of sensitive personal information. We use precise location
  and account sign-in information only to provide the service and keep it safe
  and secure;
- **appeal** if we decline your request;
- not be **discriminated against** for using these rights.

To make a request, email **support@ridevela.com** from the email address on
your account (or tell us that address so we can verify you). An authorized
agent may make a request for you with your signed permission; we will still
verify your identity with you. We answer within 45 days, and tell you if we need
up to 45 more. If we decline, you can appeal by replying to our answer; we
decide appeals within the time your state's law sets, and if we deny one you
can contact your state Attorney General.

**California.** In the last 12 months we collected the categories listed in
section 1: identifiers (name, email, mobile number, account and device IDs, IP
address), commercial information (trips, payments), geolocation, internet and
device activity (errors, app version), audio-visual information (profile photo),
professional information for drivers (licence, vehicle, and background-check
status where a check was run), and sensitive information (precise geolocation, account sign-in). We
collected them from you, your device, the other person on your trip, and the
providers in section 3, for the purposes in section 2, and disclosed them for
business purposes only to the recipients in section 3. We have not sold or
shared personal information as those terms are defined in California law.

## 7. Security

Information travels encrypted (TLS). Access to production systems is limited to
authorized staff, administrator actions are recorded in an audit log, sign-in
codes are stored only as hashes, and the database is backed up daily. No system
is perfectly secure; if a breach affects your information we will notify you and
the authorities as the law requires.

## 8. Children

FAIRSVIA is for people 18 and older. Riders must be 18 or older to have an
account. We do not knowingly collect personal information from children under
13 (or under 16 where state law sets that age); if you believe a child has
given us information, email support@ridevela.com and we will delete it.

## 9. Changes

We will post changes on this page and update the effective date. For material
changes we will tell you in the app or by email before they take effect.

## 10. Contact

STG FREIGHT SERVICES INC, dba Pelican Containers · 1111 Kane Concourse,
Suite 518, Bay Harbor Islands, FL 33154, United States ·
**support@ridevela.com**
