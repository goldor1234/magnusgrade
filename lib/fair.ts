import crypto from "crypto";

export const sha256 = (s: string) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
export const newSeed = () => crypto.randomBytes(32).toString("hex");

/**
 * Проверяемо честный генератор (commit-reveal).
 * Игрок до раунда видит sha256(server_seed) и задаёт свой client_seed.
 * Все случайные числа раунда = HMAC_SHA256(server_seed, `${client_seed}:${nonce}:${блок}`),
 * по 4 байта на число → float [0, 1). После смены сида server_seed раскрывается,
 * и любой может пересчитать все свои раунды.
 */
export function rng(serverSeed: string, clientSeed: string, nonce: number) {
  let cursor = 0;
  const cache = new Map<number, Buffer>();
  return {
    next(): number {
      const block = Math.floor(cursor / 8);
      let h = cache.get(block);
      if (!h) {
        h = crypto.createHmac("sha256", serverSeed).update(`${clientSeed}:${nonce}:${block}`).digest();
        cache.set(block, h);
      }
      const v = h.readUInt32BE((cursor % 8) * 4) / 4294967296;
      cursor++;
      return v;
    },
  };
}
export type Rng = ReturnType<typeof rng>;
