import { beforeEach, describe, expect, it } from "vitest";
import { useHomeViewStore } from "./home-view";

beforeEach(() => {
  useHomeViewStore.setState({ page: "library" });
});

describe("useHomeViewStore", () => {
  it("goTo switches the active page", () => {
    useHomeViewStore.getState().goTo("deadlines");
    expect(useHomeViewStore.getState().page).toBe("deadlines");
  });

  it("queues a page to show after the project closes and hands it out once", () => {
    const store = useHomeViewStore.getState();

    store.queuePageAfterProjectClose("deadlines");
    expect(useHomeViewStore.getState().consumeQueuedPageAfterProjectClose()).toBe("deadlines");
    expect(useHomeViewStore.getState().consumeQueuedPageAfterProjectClose()).toBeNull();

    store.queuePageAfterProjectClose("library");
    store.clearQueuedPageAfterProjectClose();
    expect(useHomeViewStore.getState().queuedPageAfterProjectClose).toBeNull();
  });
});
