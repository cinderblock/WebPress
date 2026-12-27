/** What someone sees before they're signed in, on an editor with passkeys. */

import { useState, type ReactNode } from "react";
import { acceptInvite, HasPasskey, signIn } from "./client";

/** A button that signs in, with what went wrong if it didn't. */
function Action({
  className,
  label,
  work,
}: {
  className?: string;
  label: string;
  work: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await work();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </button>
      {error && (
        <span className="msg err" role="alert">
          {error}
        </span>
      )}
    </>
  );
}

const Screen = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <main className="door">
    <h1>{title}</h1>
    {children}
  </main>
);

export const SignIn = ({
  note,
  onDone,
}: {
  /** Why they're here, if it isn't just to sign in. */
  note?: string;
  onDone: () => void;
}) => (
  <Screen title="Sign in to edit your site">
    {note && <p role="alert">{note}</p>}
    <Action
      className="primary"
      label="Sign in with your passkey"
      work={() => signIn().then(onDone)}
    />
    <p className="hint">
      First time here, or no passkey on this device? Ask whoever set up your
      site for a sign-in link.
    </p>
  </Screen>
);

export const Welcome = ({
  name,
  token,
  onDone,
  onHasPasskey,
}: {
  name: string;
  token: string;
  onDone: () => void;
  /** They don't need the link: this device can sign them in. */
  onHasPasskey: (note: string) => void;
}) => (
  <Screen title={`Hi, ${name}`}>
    <p>
      To edit your site, you sign in with a <b>passkey</b>. There&rsquo;s no
      password to remember: you use your fingerprint, your face, or whatever
      else unlocks this device.
    </p>
    <Action
      className="primary"
      label="Create your passkey"
      work={async () => {
        try {
          await acceptInvite(token);
          onDone();
        } catch (e) {
          if (!(e instanceof HasPasskey)) throw e;
          onHasPasskey(e.message);
        }
      }}
    />
    <p className="hint">
      The link you followed works once. After that, go to{" "}
      <b>{window.location.host}</b> and sign in.
    </p>
  </Screen>
);

/** Over an open editor, whose text has to stay where it is. */
export const SignInAgain = ({ onDone }: { onDone: () => void }) => (
  <div className="ask again" role="alert">
    <span>
      <b>You&rsquo;ve been signed out.</b> Anything you haven&rsquo;t saved is
      still here. Sign in, then save it.
    </span>
    <Action label="Sign in" work={() => signIn().then(onDone)} />
  </div>
);
