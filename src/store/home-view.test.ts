import { beforeEach, describe, expect, it } from "vitest";
import { useHomeViewStore } from "./home-view";

beforeEach(() => {
  useHomeViewStore.setState({ page: "library", queuedPageAfterProjectClose: null });
});

describe("useHomeViewStore", () => {
  it("goTo sets the active home page", () => {
    useHomeViewStore.getState().goTo("library");
    expect(useHomeViewStore.getState().page).toBe("library");
  });

  it("queues a page to show after the project closes and hands it out once", () => {
    const store = useHomeViewStore.getState();

    store.queuePageAfterProjectClose("library");
    expect(useHomeViewStore.getState().consumeQueuedPageAfterProjectClose()).toBe("library");
    expect(useHomeViewStore.getState().consumeQueuedPageAfterProjectClose()).toBeNull();

    store.queuePageAfterProjectClose("library");
    store.clearQueuedPageAfterProjectClose();
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBeNull();
  });
});
