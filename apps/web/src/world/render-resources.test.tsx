// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  useAdaptiveQuality,
  type AdaptiveQuality,
} from "./effects/useAdaptiveQuality.js";
import { disposeRegistry, MAT, UNIT_BOX } from "./props/sharedMaterials.js";
import { RoomContactShadows } from "./rooms/SocRoom.js";
import {
  makeCarpetTexture,
  makeFloorTileTexture,
  makePostItTexture,
} from "./textures.js";

const bake = vi.hoisted(() => vi.fn());
vi.mock("@react-three/fiber", () => ({ useFrame: vi.fn(), useThree: vi.fn() }));
vi.mock("@react-three/drei", () => ({
  ContactShadows: (props: { scale: unknown }) => {
    bake(props.scale);
    return null;
  },
}));

beforeEach(() => {
  // jsdom has no 2D canvas; every drawing call is a no-op here.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => new Proxy({}, { get: () => () => undefined, set: () => true }) as never,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  bake.mockClear();
});

describe("shared textures", () => {
  it("reuses identical requests and keeps tiling separate", () => {
    const small = makeCarpetTexture("#a3ab9c", 1, 2);
    const large = makeCarpetTexture("#a3ab9c", 3, 4);
    expect(makeCarpetTexture("#a3ab9c", 1, 2)).toBe(small);
    expect(small.repeat.toArray()).toEqual([1, 2]);
    expect(large.repeat.toArray()).toEqual([3, 4]);
    expect(makeFloorTileTexture(5, 4)).toBe(makeFloorTileTexture(5, 4));
    expect(makePostItTexture(["a"])).toBe(makePostItTexture(["a"]));
    expect(makePostItTexture(["a"])).not.toBe(makePostItTexture(["b"]));
  });
});

describe("shared resource disposal", () => {
  it("releases materials, geometry and textures but keeps them reusable", () => {
    const texture = makeCarpetTexture("#a3ab9c", 1, 2);
    const released = vi.fn();
    for (const resource of [MAT.steel, UNIT_BOX, texture])
      resource.addEventListener("dispose", released);
    disposeRegistry();
    expect(released).toHaveBeenCalledTimes(3);
    expect(makeCarpetTexture("#a3ab9c", 1, 2)).toBe(texture);
    for (const resource of [MAT.steel, UNIT_BOX, texture])
      resource.removeEventListener("dispose", released);
  });
});

it("keeps the quality object stable until an input changes", () => {
  const seen: AdaptiveQuality[] = [];
  function Probe({ seated }: { seated: boolean }) {
    seen.push(useAdaptiveQuality(seated));
    return null;
  }
  const { rerender } = render(<Probe seated={false} />);
  rerender(<Probe seated={false} />);
  expect(seen[1]).toBe(seen[0]);
  rerender(<Probe seated />);
  expect(seen.at(-1)).not.toBe(seen[0]);
});

it("bakes contact shadows once per settled layout", () => {
  vi.useFakeTimers();
  const { rerender } = render(<RoomContactShadows visible={false} layout="shut" />);
  expect(bake).not.toHaveBeenCalled();
  rerender(<RoomContactShadows visible layout="shut" />);
  act(() => { vi.advanceTimersByTime(5000); });
  rerender(<RoomContactShadows visible={false} layout="shut" />);
  rerender(<RoomContactShadows visible layout="shut" />);
  expect(bake).toHaveBeenCalledTimes(1);

  rerender(<RoomContactShadows visible layout="open" />);
  expect(bake).toHaveBeenCalledTimes(1);
  act(() => { vi.advanceTimersByTime(5000); });
  expect(bake).toHaveBeenCalledTimes(2);
  // Same array identity, so drei keeps its render targets.
  expect(bake.mock.calls[1]?.[0]).toBe(bake.mock.calls[0]?.[0]);
});
