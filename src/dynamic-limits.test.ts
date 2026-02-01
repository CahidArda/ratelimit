import { Redis } from "@upstash/redis";
import { describe, expect, test } from "bun:test";
import crypto from "node:crypto";
import { Ratelimit } from "./index";
import type { Algorithm, RatelimitResponseType, RegionContext } from "./types";

const redis = Redis.fromEnv();

type ExpectedResult = {
  /**
   * Expected limit value in response
   */
  limit: number;
  /**
   * Expected remaining tokens after consuming requestCount
   */
  remaining: number;
  /**
   * Whether requests should succeed
   */
  success: boolean;
  /**
   * Expected result from getDynamicLimit()
   */
  dynamicLimit: number | null;
};

type TestCase = {
  name: string;
  /**
   * Default limit configured in limiter
   */
  defaultLimit: number;
  /**
   * Number of requests to make
   */
  requestCount: number;
  /**
   * Whether dynamicLimits is enabled
   */
  dynamicLimitsEnabled: boolean;
  /**
   * Dynamic limit to set (null means don't call setDynamicLimit)
   */
  setDynamicLimit: number | null;
  /**
   * Expected results after consuming requestCount requests
   */
  expected: ExpectedResult;
};

const testCases: TestCase[] = [
  // Case 1: dynamicLimits: true, setDynamicLimit called
  {
    name: "dynamicLimits enabled, dynamic limit set (lower than default)",
    defaultLimit: 10,
    requestCount: 3,
    dynamicLimitsEnabled: true,
    setDynamicLimit: 3,
    expected: {
      limit: 3,
      remaining: 0,
      success: true, // 3 requests with limit 3 should succeed
      dynamicLimit: 3,
    },
  },
  {
    name: "dynamicLimits enabled, dynamic limit set (exceeds limit)",
    defaultLimit: 10,
    requestCount: 5,
    dynamicLimitsEnabled: true,
    setDynamicLimit: 3,
    expected: {
      limit: 3,
      remaining: 0,
      success: false, // 5 requests with limit 3 should fail
      dynamicLimit: 3,
    },
  },
  // Case 2: dynamicLimits: true, setDynamicLimit not called
  {
    name: "dynamicLimits enabled, no dynamic limit set (uses default)",
    defaultLimit: 10,
    requestCount: 5,
    dynamicLimitsEnabled: true,
    setDynamicLimit: null,
    expected: {
      limit: 10,
      remaining: 5,
      success: true, // 5 requests with default limit 10 should succeed
      dynamicLimit: null,
    },
  },
  // Case 3: dynamicLimits: false, setDynamicLimit not called
  {
    name: "dynamicLimits disabled, no dynamic limit (uses default)",
    defaultLimit: 10,
    requestCount: 5,
    dynamicLimitsEnabled: false,
    setDynamicLimit: null,
    expected: {
      limit: 10,
      remaining: 5,
      success: true, // 5 requests with default limit 10 should succeed
      dynamicLimit: null,
    },
  },
];

// Test cases for per-identifier dynamic limits
type PerIdentifierTestCase = {
  name: string;
  defaultLimit: number;
  globalDynamicLimit: number | null;
  identifierDynamicLimit: number | null;
  requestCount: number;
  expected: {
    limit: number;
    remaining: number;
    success: boolean;
  };
};

const perIdentifierTestCases: PerIdentifierTestCase[] = [
  {
    name: "per-identifier limit takes precedence over global limit",
    defaultLimit: 10,
    globalDynamicLimit: 5,
    identifierDynamicLimit: 3,
    requestCount: 3,
    expected: {
      limit: 3,
      remaining: 0,
      success: true, // 3 requests with identifier limit 3 should succeed
    },
  },
  {
    name: "per-identifier limit takes precedence over global limit (exceeds identifier limit)",
    defaultLimit: 10,
    globalDynamicLimit: 5,
    identifierDynamicLimit: 3,
    requestCount: 4,
    expected: {
      limit: 3,
      remaining: 0,
      success: false, // 4 requests with identifier limit 3 should fail
    },
  },
  {
    name: "global limit used when no identifier limit is set",
    defaultLimit: 10,
    globalDynamicLimit: 5,
    identifierDynamicLimit: null,
    requestCount: 5,
    expected: {
      limit: 5,
      remaining: 0,
      success: true, // 5 requests with global limit 5 should succeed
    },
  },
  {
    name: "default limit used when neither identifier nor global limit is set",
    defaultLimit: 10,
    globalDynamicLimit: null,
    identifierDynamicLimit: null,
    requestCount: 5,
    expected: {
      limit: 10,
      remaining: 5,
      success: true, // 5 requests with default limit 10 should succeed
    },
  },
  {
    name: "identifier limit higher than global limit still takes precedence",
    defaultLimit: 10,
    globalDynamicLimit: 3,
    identifierDynamicLimit: 8,
    requestCount: 6,
    expected: {
      limit: 8,
      remaining: 2,
      success: true, // 6 requests with identifier limit 8 should succeed
    },
  },
];

function run(
  limiterName: string,
  limiterBuilder: (limit: number) => Algorithm<RegionContext>
) {
  describe(limiterName, () => {
    // Test error cases
    test("should throw error when setDynamicLimit called with dynamicLimits disabled", async () => {
      const ratelimit = new Ratelimit({
        redis,
        limiter: limiterBuilder(10),
        prefix: crypto.randomUUID(),
      });

      await expect(async () => {
        await ratelimit.setDynamicLimit({ limit: 100 });
      }).toThrow("dynamicLimits must be enabled");
    });

    test("should throw error when getDynamicLimit called with dynamicLimits disabled", async () => {
      const ratelimit = new Ratelimit({
        redis,
        limiter: limiterBuilder(10),
        prefix: crypto.randomUUID(),
      });

      await expect(async () => {
        await ratelimit.getDynamicLimit();
      }).toThrow("dynamicLimits must be enabled");
    });

    // Test all cases
    for (const tc of testCases) {
      test(tc.name, async () => {
        const prefix = crypto.randomUUID();
        const ratelimit = new Ratelimit({
          redis,
          limiter: limiterBuilder(tc.defaultLimit),
          prefix,
          dynamicLimits: tc.dynamicLimitsEnabled,
          ephemeralCache: false, // Disable cache for accurate testing
        });

        const identifier = crypto.randomUUID();

        // Set dynamic limit if specified
        if (tc.setDynamicLimit !== null) {
          await ratelimit.setDynamicLimit({ limit: tc.setDynamicLimit });
        }

        // Verify getDynamicLimit before making requests
        if (tc.dynamicLimitsEnabled) {
          const { dynamicLimit } = await ratelimit.getDynamicLimit();
          expect(dynamicLimit).toBe(tc.expected.dynamicLimit);
        }

        // Make requests using rate parameter
        const result = await ratelimit.limit(identifier, { rate: tc.requestCount });

        // Verify result
        expect(result.success).toBe(tc.expected.success);
        expect(result.limit).toBe(tc.expected.limit);
        expect(result.remaining).toBe(tc.expected.remaining);

        // Verify getDynamicLimit after request
        if (tc.dynamicLimitsEnabled) {
          const { dynamicLimit } = await ratelimit.getDynamicLimit();
          expect(dynamicLimit).toBe(tc.expected.dynamicLimit);
        }

        // Verify getRemaining after request
        const finalRemaining = await ratelimit.getRemaining(identifier);
        expect(finalRemaining.limit).toBe(tc.expected.limit);
        expect(finalRemaining.remaining).toBe(tc.expected.remaining);
      });
    }

    // Test per-identifier dynamic limits
    for (const tc of perIdentifierTestCases) {
      test(`per-identifier: ${tc.name}`, async () => {
        const prefix = crypto.randomUUID();
        const ratelimit = new Ratelimit({
          redis,
          limiter: limiterBuilder(tc.defaultLimit),
          prefix,
          dynamicLimits: true,
          ephemeralCache: false, // Disable cache for accurate testing
        });

        const identifier = crypto.randomUUID();

        // Set global dynamic limit if specified
        if (tc.globalDynamicLimit !== null) {
          await ratelimit.setDynamicLimit({ limit: tc.globalDynamicLimit });
        }

        // Set identifier dynamic limit if specified
        if (tc.identifierDynamicLimit !== null) {
          await ratelimit.setDynamicLimit({ limit: tc.identifierDynamicLimit, identifier });
        }

        // Verify getDynamicLimit for identifier
        const { dynamicLimit: identifierLimit } = await ratelimit.getDynamicLimit({ identifier });
        expect(identifierLimit).toBe(tc.identifierDynamicLimit);

        // Verify getDynamicLimit for global
        const { dynamicLimit: globalLimit } = await ratelimit.getDynamicLimit();
        expect(globalLimit).toBe(tc.globalDynamicLimit);

        // Make requests using rate parameter
        const result = await ratelimit.limit(identifier, { rate: tc.requestCount });

        // Verify result
        expect(result.success).toBe(tc.expected.success);
        expect(result.limit).toBe(tc.expected.limit);
        expect(result.remaining).toBe(tc.expected.remaining);

        // Verify getRemaining after request
        const finalRemaining = await ratelimit.getRemaining(identifier);
        expect(finalRemaining.limit).toBe(tc.expected.limit);
        expect(finalRemaining.remaining).toBe(tc.expected.remaining);
      });
    }

    // Test removing per-identifier dynamic limit
    test("removing per-identifier limit falls back to global limit", async () => {
      const prefix = crypto.randomUUID();
      const ratelimit = new Ratelimit({
        redis,
        limiter: limiterBuilder(10),
        prefix,
        dynamicLimits: true,
        ephemeralCache: false,
      });

      const identifier = crypto.randomUUID();

      // Set both global and identifier limits
      await ratelimit.setDynamicLimit({ limit: 5 });
      await ratelimit.setDynamicLimit({ limit: 3, identifier });

      // First request should use identifier limit (3)
      const result1 = await ratelimit.limit(identifier, { rate: 2 });
      expect(result1.limit).toBe(3);
      expect(result1.remaining).toBe(1);

      // Remove identifier limit
      await ratelimit.setDynamicLimit({ limit: false, identifier });

      // Verify identifier limit is removed
      const { dynamicLimit: identifierLimit } = await ratelimit.getDynamicLimit({ identifier });
      expect(identifierLimit).toBeNull();

      // Now should use global limit (5) - but tokens already consumed remain
      const result2 = await ratelimit.limit(identifier);
      expect(result2.limit).toBe(5);
    });

    // Test different identifiers have different limits
    test("different identifiers can have different limits", async () => {
      const prefix = crypto.randomUUID();
      const ratelimit = new Ratelimit({
        redis,
        limiter: limiterBuilder(10),
        prefix,
        dynamicLimits: true,
        ephemeralCache: false,
      });

      const identifier1 = crypto.randomUUID();
      const identifier2 = crypto.randomUUID();

      // Set different limits for different identifiers
      await ratelimit.setDynamicLimit({ limit: 3, identifier: identifier1 });
      await ratelimit.setDynamicLimit({ limit: 7, identifier: identifier2 });

      // Request for identifier1 should use its limit (3)
      const result1 = await ratelimit.limit(identifier1, { rate: 3 });
      expect(result1.limit).toBe(3);
      expect(result1.remaining).toBe(0);
      expect(result1.success).toBe(true);

      // Request for identifier2 should use its limit (7)
      const result2 = await ratelimit.limit(identifier2, { rate: 5 });
      expect(result2.limit).toBe(7);
      expect(result2.remaining).toBe(2);
      expect(result2.success).toBe(true);
    });

    // Test ephemeral cache behavior with dynamic limits
    const cacheTestCases = [
      {
        name: "with cache enabled - should block via cache after dynamic limit is removed",
        ephemeralCache: undefined, // undefined means cache is enabled by default
        expectedSecondCallSuccess: false,
        expectedSecondCallReason: "cacheBlock" as RatelimitResponseType | undefined,
      },
      {
        name: "with cache disabled - behavior after dynamic limit is removed",
        ephemeralCache: false as const,
        expectedSecondCallSuccess: undefined, // Will vary by algorithm
        expectedSecondCallReason: undefined as RatelimitResponseType | undefined,
      },
    ] as const;

    for (const cacheTest of cacheTestCases) {
      test(cacheTest.name, async () => {
        const prefix = crypto.randomUUID();
        const ratelimit = new Ratelimit({
          redis,
          limiter: limiterBuilder(10), // default limit: 10
          prefix,
          dynamicLimits: true,
          ephemeralCache: cacheTest.ephemeralCache,
        });

        const identifier = crypto.randomUUID();

        // Set dynamic limit to 3 (lower than default 10)
        await ratelimit.setDynamicLimit({ limit: 3 });

        // Make a request with rate=5, which exceeds dynamic limit (3) but not default (10)
        const firstResult = await ratelimit.limit(identifier, { rate: 5 });
        
        // First call should fail due to dynamic limit
        expect(firstResult.success).toBe(false);
        expect(firstResult.limit).toBe(3);
        expect(firstResult.remaining).toBe(0);

        // Remove the dynamic limit
        await ratelimit.setDynamicLimit({ limit: false });

        // Verify dynamic limit is removed
        const { dynamicLimit } = await ratelimit.getDynamicLimit();
        expect(dynamicLimit).toBeNull();

        // Second call behavior depends on cache setting
        const secondResult = await ratelimit.limit(identifier);
        if (cacheTest.expectedSecondCallReason) {
          expect(secondResult.reason).toBe(cacheTest.expectedSecondCallReason);
        } else {
          expect(secondResult.reason).toBeUndefined();
        }
        
        if (cacheTest.expectedSecondCallSuccess === undefined) {
          // When cache is disabled, behavior differs by algorithm
          if (limiterName === "tokenBucket") {
            // tokenBucket still fails because it has 0 tokens stored and needs refill time
            expect(secondResult.success).toBe(false);
            expect(secondResult.limit).toBe(10);
            expect(secondResult.remaining).toBe(0);
          } else {
            // fixedWindow/slidingWindow succeed because they track used tokens
            expect(secondResult.success).toBe(true);
            expect(secondResult.limit).toBe(10);
            expect(secondResult.remaining).toBe(4); // 10 - 5 (first) - 1 (second) = 4
          }
        } else {
          expect(secondResult.success).toBe(cacheTest.expectedSecondCallSuccess);
        }
        
        if (cacheTest.expectedSecondCallSuccess === false && cacheTest.expectedSecondCallReason === "cacheBlock") {
          // Cache block case - no other checks needed
        }
      });
    }
  });
}

describe("Dynamic Limits", () => {
  run("fixedWindow", (limit) => Ratelimit.fixedWindow(limit, "1000 s"));
  run("slidingWindow", (limit) => Ratelimit.slidingWindow(limit, "1000 s"));
  run("tokenBucket", (limit) => Ratelimit.tokenBucket(limit, "1000 s", limit));
});
