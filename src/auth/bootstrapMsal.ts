import type { AccountInfo, AuthenticationResult } from '@azure/msal-browser';

export type MsalBootstrapInstance = {
  initialize: () => Promise<void>;
  handleRedirectPromise: () => Promise<AuthenticationResult | null>;
  getAllAccounts: () => AccountInfo[];
  getActiveAccount: () => AccountInfo | null;
  setActiveAccount: (account: AccountInfo | null) => void;
};

export type MsalBootstrapResult =
  | { ok: true }
  | { ok: false; message: string };

export async function initializeMsalAccount(
  msalInstance: MsalBootstrapInstance,
): Promise<MsalBootstrapResult> {
  try {
    await msalInstance.initialize();

    try {
      const redirectResult = await msalInstance.handleRedirectPromise();
      if (redirectResult?.account) {
        msalInstance.setActiveAccount(redirectResult.account);
      }
    } catch (redirectError) {
      console.error('Tenant Graph MSAL redirect handling failed:', redirectError);
    }

    const existingAccount = msalInstance.getAllAccounts()[0];
    if (existingAccount && !msalInstance.getActiveAccount()) {
      msalInstance.setActiveAccount(existingAccount);
    }

    return { ok: true };
  } catch (error) {
    console.error('Tenant Graph MSAL initialization failed:', error);
    const detail = error instanceof Error && error.message ? ` (${error.message})` : '';
    return {
      ok: false,
      message: `Unable to initialize Microsoft sign-in${detail}. Check browser storage permissions or open the sample tenant instead.`,
    };
  }
}
