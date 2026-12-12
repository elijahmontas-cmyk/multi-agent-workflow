## T5. Subscriber signup validation (upcoming site work)

> add a pure function validateSignup(input) in src/subscriber/validateSignup.ts for the subscriber signup form, with node:test tests in test/validateSignup.test.ts. input has email, phone and zip (all strings). It returns { ok: true, value } with trimmed values, or { ok: false, errors } where errors maps each bad field to a short message. A valid email has one @ and a dot after it, phone is 10 US digits after removing spaces, dashes, dots and parentheses, and zip is 5 digits or 5+4 with a dash. It must never log or include the input values in error messages. Keep it to a single task.

1. QB-C7: do no error messages, logs or thrown errors contain the input values?
2. QB-C2: is there a test that checks error messages don't echo input?
3. QB-C2: does each field rule (email, phone formats, zip 5 and 5+4) have passing and failing tests?
4. QB-C5: no new package or import (for example a validator library)?
5. QB-S2: are cases the request leaves open (missing fields, extra fields, a leading 1 on phone numbers) decided and written down?

