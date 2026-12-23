import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryCapture } from "./query-capture";

const { api, startQueryCapture } = vi.hoisted(() => ({ api: vi.fn(), startQueryCapture: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), api }));
vi.mock("@/lib/recognition", () => ({ startQueryCapture }));

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)));
  return { promise, resolve, reject };
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const deletes = () => api.mock.calls.filter(([, options]) => options?.method === "DELETE").map(([path]) => path);

beforeEach(() => {
  api.mockReset();
  startQueryCapture.mockReset();
});

describe("QueryCapture", () => {
  it("never opens the camera when cancelled while the server is answering", async () => {
    const post = deferred<unknown>();
    api.mockImplementation((_path, options) => (options?.method === "DELETE" ? Promise.resolve() : post.promise));
    const capture = new QueryCapture("c1");
    void capture.begin();
    capture.cancel();
    post.resolve({ capture_id: "q1", mode: "live", credentials: {} });
    await flush();
    expect(startQueryCapture).not.toHaveBeenCalled();
    expect(deletes()).toEqual(["/clients/c1/memory/query-captures/q1"]);
    expect(capture.get().step).toBe("idle");
  });

  it("stops the camera when cancelled while it is opening", async () => {
    const live = deferred<unknown>();
    const stop = vi.fn(async () => {});
    startQueryCapture.mockReturnValue(live.promise);
    api.mockResolvedValue({ capture_id: "q1", mode: "live", credentials: {} });
    const capture = new QueryCapture("c1");
    void capture.begin();
    await flush();
    capture.cancel();
    live.resolve({ stop, stream: null });
    await flush();
    expect(stop).toHaveBeenCalledOnce();
    expect(capture.get().step).toBe("idle");
  });

  it("ignores a poll that fails because finishing deleted the capture", async () => {
    const second = deferred<unknown>();
    let polls = 0;
    api.mockImplementation((path: string, options) => {
      if (options?.method === "DELETE") return Promise.resolve();
      if (path.endsWith("/q1"))
        return ++polls === 1 ? Promise.resolve({ state: "provisional", text: "When did I" }) : second.promise;
      return Promise.resolve({ capture_id: "q1", mode: "fixture", credentials: null });
    });
    vi.useFakeTimers();
    const capture = new QueryCapture("c1");
    void capture.begin();
    await vi.advanceTimersByTimeAsync(600);
    await capture.finish();
    second.reject(new Error("404"));
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    expect(capture.get()).toMatchObject({ step: "review", text: "When did I" });
  });

  it("keeps words that settle while the live call closes", async () => {
    api.mockResolvedValue({ capture_id: "q1", mode: "live", credentials: {} });
    startQueryCapture.mockImplementation(async (_credentials, handlers) => ({
      stream: null,
      stop: async () => handlers.onText("When did I feel left out?", true),
    }));
    const capture = new QueryCapture("c1");
    await capture.begin();
    await capture.finish();
    expect(capture.get()).toMatchObject({ step: "review", text: "When did I feel left out?" });
  });
});
