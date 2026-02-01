import * as Single from "./single"
import * as Multi from "./multi"
import { resetScript } from "./reset"

export type ScriptInfo = {
  script: string,
  hash: string
}

type Algorithm = {
  limit: ScriptInfo,
  getRemaining: ScriptInfo,
}

type AlgorithmKind =
  | "fixedWindow"
  | "slidingWindow"
  | "tokenBucket"
  | "cachedFixedWindow"

export const SCRIPTS: {
  singleRegion: Record<AlgorithmKind, Algorithm>,
  multiRegion: Record<Exclude<AlgorithmKind, "tokenBucket" | "cachedFixedWindow">, Algorithm>,
} = {
  singleRegion: {
    fixedWindow: {
      limit: {
        script: Single.fixedWindowLimitScript,
        hash: "e15bd2e44ee7410387921d1559f8956d1b6e0223"
      },
      getRemaining: {
        script: Single.fixedWindowRemainingTokensScript,
        hash: "50fa263e7dc4741c11e47e11a53fb6d73aa22fd4"
      },
    },
    slidingWindow: {
      limit: {
        script: Single.slidingWindowLimitScript,
        hash: "6f5b831ce936199deb893628e87ba161d9949e3e"
      },
      getRemaining: {
        script: Single.slidingWindowRemainingTokensScript,
        hash: "dfbc907c877b4a9428f1d9813892914dca0372c5"
      },
    },
    tokenBucket: {
      limit: {
        script: Single.tokenBucketLimitScript,
        hash: "2d0a32a0357a3bb8f4c6b218f066c5d0a4b6eba3"
      },
      getRemaining: {
        script: Single.tokenBucketRemainingTokensScript,
        hash: "54ac69e3754559fc677a91b966b627246a0bdbc2"
      },
    },
    cachedFixedWindow: {
      limit: {
        script: Single.cachedFixedWindowLimitScript,
        hash: "c26b12703dd137939b9a69a3a9b18e906a2d940f"
      },
      getRemaining: {
        script: Single.cachedFixedWindowRemainingTokenScript,
        hash: "8e8f222ccae68b595ee6e3f3bf2199629a62b91a"
      },
    }
  },
  multiRegion: {
    fixedWindow: {
      limit: {
        script: Multi.fixedWindowLimitScript,
        hash: "a8c14f3835aa87bd70e5e2116081b81664abcf5c"
      },
      getRemaining: {
        script: Multi.fixedWindowRemainingTokensScript,
        hash: "8ab8322d0ed5fe5ac8eb08f0c2e4557f1b4816fd"
      },
    },
    slidingWindow: {
      limit: {
        script: Multi.slidingWindowLimitScript,
        hash: "1e7ca8dcd2d600a6d0124a67a57ea225ed62921b"
      },
      getRemaining: {
        script: Multi.slidingWindowRemainingTokensScript,
        hash: "558c9306b7ec54abb50747fe0b17e5d44bd24868"
      },
    },
  }
}

/** COMMON */
export const RESET_SCRIPT: ScriptInfo = {
  script: resetScript,
  hash: "54bd274ddc59fb3be0f42deee2f64322a10e2b50"
}
