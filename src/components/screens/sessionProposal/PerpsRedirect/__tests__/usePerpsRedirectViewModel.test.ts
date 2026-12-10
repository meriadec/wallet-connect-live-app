import { act, renderHook, waitFor } from "@/tests/test.utils";
import { createHookWrapper, type TestStore } from "@/tests/hook-test.utils";
import sessionProposal from "@/data/mocks/sessionProposal.example.json";
import type { ProposalTypes } from "@walletconnect/types";
import { useQueryClient } from "@tanstack/react-query";
import { createStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  perpsRedirectQueryKey,
  usePerpsRedirectViewModel,
} from "../usePerpsRedirectViewModel";

vi.mock("@/store/wallet-api.store", async () => {
  const { atom } = await import("jotai");
  return {
    walletAPIClientAtom: atom(null),
    walletInfoAtom: atom({ wallet: { name: "ledger-live-desktop" } }),
  };
});

vi.mock("@/store/walletKit.store", async () => {
  const { atom } = await import("jotai");
  return {
    verifyContextByRequestAtom: atom({}),
    getVerifyContextKey: (type: string, id: number) => `${type}:${id}`,
  };
});

import { walletAPIClientAtom } from "@/store/wallet-api.store";
import { verifyContextByRequestAtom } from "@/store/walletKit.store";

const hyperliquidProposal = {
  ...sessionProposal,
  proposer: {
    ...sessionProposal.proposer,
    metadata: {
      ...sessionProposal.proposer.metadata,
      url: "https://app.hyperliquid.xyz",
    },
  },
} as ProposalTypes.Struct;

describe("usePerpsRedirectViewModel", () => {
  let store: TestStore;
  const request = vi.fn();

  function givenFlags(variant: "banner" | "modal", perpsEnabled = true) {
    request.mockImplementation((method: string) =>
      method === "custom.featureFlags.get"
        ? Promise.resolve({
            features: {
              ptxPerpsWalletConnectRedirect: {
                enabled: true,
                params: { variant, dappDomains: ["app.hyperliquid.xyz"] },
              },
              ptxPerpsLiveApp: { enabled: perpsEnabled },
            },
          })
        : Promise.resolve(undefined),
    );
  }

  function render(proposal = hyperliquidProposal) {
    return renderHook(
      () => {
        const queryClient = useQueryClient();
        const viewModel = usePerpsRedirectViewModel(proposal, "proposal");
        // Read at render time: the view model re-renders when the config query settles, so
        // `configLoaded` is true in the very render that can show a variant.
        const configLoaded =
          queryClient.getQueryState([
            ...perpsRedirectQueryKey,
            "ledger-live-desktop",
          ])?.status === "success";
        return { ...viewModel, configLoaded };
      },
      { wrapper: createHookWrapper(store) },
    );
  }

  // Absence checks are only meaningful once the feature-flag response has been rendered:
  // before that, `variant` is null whatever the rules say.
  async function waitForConfig(result: { current: { configLoaded: boolean } }) {
    await waitFor(() => expect(result.current.configLoaded).toBe(true));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    store = createStore();
    store.set(walletAPIClientAtom as never, { request });
  });

  it.each(["banner", "modal"] as const)(
    "shows the %s variant to a Hyperliquid user",
    async (variant) => {
      givenFlags(variant);
      const { result } = render();

      await waitFor(() => expect(result.current.variant).toBe(variant));
    },
  );

  it("shows nothing for another dApp", async () => {
    givenFlags("banner");
    const { result } = render(sessionProposal as ProposalTypes.Struct);

    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
  });

  it("shows nothing when perps is off", async () => {
    givenFlags("banner", false);
    const { result } = render();

    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
  });

  it("shows nothing to a dApp flagged as a scam", async () => {
    givenFlags("banner");
    store.set(verifyContextByRequestAtom as never, {
      [`proposal:${hyperliquidProposal.id}`]: {
        verified: {
          origin: "https://app.hyperliquid.xyz",
          validation: "VALID",
          isScam: true,
        },
      },
    });
    const { result } = render();

    await waitForConfig(result);
    expect(result.current.variant).toBeNull();
  });

  it("does not show the modal again once dismissed", async () => {
    givenFlags("modal");
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("modal"));

    act(() => result.current.onDismiss());

    expect(result.current.variant).toBeNull();
  });

  it("opens perps and closes the modal on Explore", async () => {
    givenFlags("modal");
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("modal"));

    act(() => result.current.onExplore());

    expect(request).toHaveBeenCalledWith("custom.deeplink.open", {
      url: "ledgerwallet://perps",
    });
    expect(result.current.variant).toBeNull();
  });

  it("keeps the banner after Explore", async () => {
    givenFlags("banner");
    const { result } = render();
    await waitFor(() => expect(result.current.variant).toBe("banner"));

    act(() => result.current.onExplore());

    expect(result.current.variant).toBe("banner");
  });
});
