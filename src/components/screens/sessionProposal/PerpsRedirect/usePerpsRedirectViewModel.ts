import useAnalytics from "@/hooks/useAnalytics";
import { walletAPIClientAtom, walletInfoAtom } from "@/store/wallet-api.store";
import {
  getVerifyContextKey,
  verifyContextByRequestAtom,
  type VerifyRequestType,
} from "@/store/walletKit.store";
import {
  fetchPerpsRedirectConfig,
  getTrustedDappUrl,
  isRedirectedDapp,
  openPerps,
  type PerpsRedirectVariant,
} from "@/utils/perpsRedirect";
import { getUrlOrigin } from "@/utils/dappInfo";
import { useQuery } from "@tanstack/react-query";
import type { ProposalTypes } from "@walletconnect/types";
import { atom, useAtom, useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo, useRef } from "react";

export const perpsRedirectQueryKey = ["perpsRedirectConfig"];

export const PERPS_REDIRECT_EVENTS = {
  viewed: "perps_redirect_viewed",
  ctaClicked: "perps_redirect_cta_clicked",
  dismissed: "perps_redirect_dismissed",
} as const;

const PAGE = "Wallet Connect Session Request";

// In memory on purpose: a dismissed modal shows again on the next launch of the live app.
export const perpsRedirectDismissedAtom = atom(false);

export type PerpsRedirectViewModel = {
  variant: PerpsRedirectVariant | null;
  onExplore: () => void;
  onDismiss: () => void;
};

export function usePerpsRedirectViewModel(
  proposal: ProposalTypes.Struct,
  verifyType: VerifyRequestType,
): PerpsRedirectViewModel {
  const client = useAtomValue(walletAPIClientAtom);
  const walletInfo = useAtomValue(walletInfoAtom);
  const verifyContext = useAtomValue(verifyContextByRequestAtom)[
    getVerifyContextKey(verifyType, proposal.id)
  ];
  const [dismissed, setDismissed] = useAtom(perpsRedirectDismissedAtom);

  const walletName = walletInfo.wallet.name;
  const { data: config } = useQuery({
    queryKey: [...perpsRedirectQueryKey, walletName],
    queryFn: () => fetchPerpsRedirectConfig(client, walletName),
  });

  const isRedirected =
    !!config &&
    isRedirectedDapp(
      proposal.proposer.metadata.url,
      verifyContext,
      config.dappDomains,
    );

  const variant: PerpsRedirectVariant | null = !isRedirected
    ? null
    : config.variant === "modal" && dismissed
      ? null
      : config.variant;

  const analytics = useAnalytics();
  const { name: dapp, url: dappUrl } = proposal.proposer.metadata;
  // The URL that made the dApp eligible, and its origin only: a declared URL's path or query
  // may identify the user.
  const url = getUrlOrigin(getTrustedDappUrl(dappUrl, verifyContext));
  const eventProperties = useMemo(
    () => ({ variant, dapp, url, page: PAGE }),
    [variant, dapp, url],
  );

  // One `viewed` per display, and at most one `dismissed` for it, even if the dialog reports
  // its closing twice or the effect runs again (new analytics properties, React strict mode).
  const displayedRef = useRef<string | null>(null);
  const dismissTrackedRef = useRef(false);
  useEffect(() => {
    if (!variant) {
      displayedRef.current = null;
      return;
    }
    const display = `${proposal.id}:${variant}`;
    if (displayedRef.current === display) return;
    displayedRef.current = display;
    dismissTrackedRef.current = false;
    analytics.track(PERPS_REDIRECT_EVENTS.viewed, eventProperties);
  }, [analytics, eventProperties, proposal.id, variant]);

  const onDismiss = useCallback(() => {
    if (!dismissTrackedRef.current) {
      dismissTrackedRef.current = true;
      analytics.track(PERPS_REDIRECT_EVENTS.dismissed, eventProperties);
    }
    setDismissed(true);
  }, [analytics, eventProperties, setDismissed]);

  const onExplore = useCallback(() => {
    analytics.track(PERPS_REDIRECT_EVENTS.ctaClicked, eventProperties);
    setDismissed(true);
    openPerps(client).catch((error: unknown) => {
      console.warn("Could not open perps", error);
    });
  }, [analytics, client, eventProperties, setDismissed]);

  return { variant, onExplore, onDismiss };
}
