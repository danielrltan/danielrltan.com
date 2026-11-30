export function isTuneMode(scene: string): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("tune") === scene
  );
}
