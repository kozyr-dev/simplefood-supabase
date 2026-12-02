import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import Box from '@mui/material/Box';
import MuiButton from '@mui/material/Button';
import CardContent from '@mui/material/CardContent';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import {
  AppBar,
  Form,
  Login,
  PasswordInput,
  required,
  TextInput,
  TitlePortal,
  useLogin,
  useNotify,
} from 'react-admin';
import { Link } from 'react-router-dom';
import logo from './assets/logo.png';
import logoMark from './assets/logo-mark.png';
import { TURNSTILE_SITE_KEY } from './env';

/*
 * The shop's logo (frontend/public/logo*.png). It's white, made for the
 * site's green header, so it sits on the brand green here too.
 */
const BRAND_GREEN = '#46ba3c';

/** The top bar: the logo mark (to the dashboard), then the page's title. */
export function AppBarWithLogo() {
  return (
    <AppBar>
      <Box
        component={Link}
        to="/"
        aria-label="SimpleFood: dashboard"
        sx={{
          display: 'grid',
          placeItems: 'center',
          width: 32,
          height: 32,
          mr: 1.5,
          flexShrink: 0,
          // A round badge, like the site's icon.
          borderRadius: '50%',
          bgcolor: BRAND_GREEN,
        }}
      >
        <Box component="img" src={logoMark} alt="" sx={{ height: 20 }} />
      </Box>
      <TitlePortal />
    </AppBar>
  );
}

/** Auth's codes, in words (the API's own messages are terse). */
const LOGIN_ERRORS: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  captcha_failed: 'The "I\'m not a robot" check failed: try again.',
  user_banned: 'This account is blocked.',
  email_not_confirmed:
    'Confirm the email address first (the link in the sign-up email).',
  over_request_rate_limit: 'Too many attempts: wait a minute.',
};

/** Email, password and the Turnstile check (Auth requires it on every sign-in). */
function LoginWithCaptcha() {
  const login = useLogin();
  const notify = useNotify();
  const turnstile = useRef<TurnstileInstance | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (values: { email?: string; password?: string }) => {
    if (!token) return;
    setBusy(true);
    try {
      await login({
        email: values.email?.trim(),
        password: values.password,
        captchaToken: token,
      });
    } catch (error) {
      const { code, message } = (error ?? {}) as {
        code?: string;
        message?: string;
      };
      notify((code && LOGIN_ERRORS[code]) || message || 'Sign-in failed', {
        type: 'error',
      });
    } finally {
      // A token is good for one try.
      setToken(null);
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  return (
    <Form
      onSubmit={(values: { email?: string; password?: string }) =>
        void submit(values)
      }
    >
      <CardContent
        sx={{ display: 'flex', flexDirection: 'column', minWidth: 300 }}
      >
        <TextInput
          autoFocus
          source="email"
          label="Email"
          type="email"
          autoComplete="email"
          validate={required()}
        />
        <PasswordInput
          source="password"
          label="Password"
          autoComplete="current-password"
          validate={required()}
        />
        {TURNSTILE_SITE_KEY ? (
          <Turnstile
            ref={turnstile}
            siteKey={TURNSTILE_SITE_KEY}
            onSuccess={setToken}
            onExpire={() => setToken(null)}
            onError={() => setToken(null)}
            options={{ size: 'flexible' }}
          />
        ) : (
          <Typography color="error" variant="body2">
            VITE_TURNSTILE_SITE_KEY is not set.
          </Typography>
        )}
        <MuiButton
          type="submit"
          variant="contained"
          disabled={busy || !token}
          sx={{ mt: 2 }}
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </MuiButton>
      </CardContent>
    </Form>
  );
}

/** Sign-in by email (accounts log in by email only), under the full logo. */
export function LoginPage() {
  return (
    <Login
      avatarIcon={
        <Box
          component="img"
          src={logo}
          alt="SimpleFood"
          sx={{ height: 28, display: 'block' }}
        />
      }
    >
      <LoginWithCaptcha />
    </Login>
  );
}
