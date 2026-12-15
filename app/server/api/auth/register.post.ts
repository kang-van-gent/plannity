export default defineEventHandler(async (event) => {
  const body = await readBody<{ name?: string; email?: string; password?: string; acceptTerms?: boolean; referralCode?: string; referralSource?: string }>(event)
  // Invite & Earn: forwarded as-is; Strapi validates it and never fails sign-up over it.
  const referral = typeof body.referralCode === 'string' && body.referralCode.trim()
    ? { referralCode: body.referralCode.trim().slice(0, 24), referralSource: body.referralSource === 'LINK' ? 'LINK' : 'CODE' }
    : {}
  if (!body.acceptTerms) {
    throw createError({ statusCode: 400, data: { error: { code: 'INVALID_INPUT', message: 'Terms must be accepted', fieldErrors: { acceptTerms: 'must_accept' } } } })
  }
  try {
    const res = await $fetch<{ jwt?: string; refreshToken?: string; user: Record<string, unknown> }>(`${strapiBase(event)}/api/auth/local/register`, {
      method: 'POST',
      headers: traceHeaders(event),
      body: { username: body.email, email: body.email, password: body.password, name: body.name?.trim() || undefined, ...referral },
    })
    // With email confirmation enabled Strapi returns no JWT until verified.
    if (res.jwt) setJwtCookie(event, res.jwt, res.refreshToken)
    return { user: toAppUser(res.user), token: res.jwt ? '1' : '' }
  } catch (e) {
    // Strapi creates the account first, then fails if the confirmation email can't be sent
    // (mail provider down / sender not verified). The page shows "check your inbox" with Resend.
    const msg = (e as { data?: { error?: { message?: string } } }).data?.error?.message ?? ''
    if (/error sending confirmation email/i.test(msg)) {
      throw createError({ statusCode: 502, data: { error: { code: 'CONFIRMATION_EMAIL_FAILED', message: 'Account created, but the confirmation email could not be sent' } } })
    }
    rethrow(e)
  }
})
