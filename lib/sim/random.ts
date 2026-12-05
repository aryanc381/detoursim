/** A seeded random stream: the same seed always replays the same run. */
export interface Random {
  /** Uniform in [0, 1). */
  next(): number;
  exponential(mean: number): number;
  /** Positive, with the given mean and spread (`variation` = stddev / mean). */
  spread(mean: number, variation: number): number;
  /** Wear-out failure time: unlikely soon after service, likelier with age. */
  wearOut(mean: number): number;
}

/**
 * A stream for each thing that draws, by name: each source, machine and unit
 * has its own, so changing one part of a plant leaves every other part's luck
 * as it was. Two plants run on one seed meet the same arrivals and breakdowns.
 */
export function createStreams(seed: number): (name: string) => Random {
  const streams = new Map<string, Random>();
  return (name) => {
    let stream = streams.get(name);
    if (!stream) {
      // FNV-1a over the seed and the name.
      let hash = 0x811c9dc5;
      for (const char of `${seed}:${name}`) {
        hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
      }
      stream = createRandom(hash);
      streams.set(name, stream);
    }
    return stream;
  };
}

export function createRandom(seed: number): Random {
  let state = seed >>> 0;
  // mulberry32
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());

  return {
    next,
    exponential: (mean) => -mean * Math.log(1 - next()),
    spread(mean, variation) {
      if (variation <= 0) return mean;
      // Log-normal with the requested mean and coefficient of variation.
      const sigma2 = Math.log(1 + variation * variation);
      return mean * Math.exp(Math.sqrt(sigma2) * normal() - sigma2 / 2);
    },
    // Weibull with shape 2; its mean is scale * Γ(1.5) = scale * √π / 2.
    wearOut: (mean) =>
      ((2 * mean) / Math.sqrt(Math.PI)) * Math.sqrt(-Math.log(1 - next())),
  };
}

/**
 * A Poisson draw by Knuth's method: how many arrivals land in one step when
 * `mean` arrive on average. Fine for the small per-second means a road sees.
 */
export function poisson(random: Random, mean: number): number {
  if (mean <= 0) return 0;
  const limit = Math.exp(-mean);
  let count = 0;
  let product = random.next();
  while (product > limit) {
    count++;
    product *= random.next();
  }
  return count;
}
