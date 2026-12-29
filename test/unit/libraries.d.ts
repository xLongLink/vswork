declare namespace Mocha {
    interface Suite {
        hasOnly(): boolean;
    }
}

declare module 'mocha/lib/reporters/base.js' {
    export default class Base {
        constructor(runner: NodeJS.EventEmitter, options: Mocha.MochaOptions);
        stats: Mocha.Stats;
    }
}

declare module 'mocha/lib/stats-collector.js' {
    export default function createStatsCollector(runner: NodeJS.EventEmitter): void;
}

declare module 'mocha-junit-reporter' {
    export default class MochaJUnitReporter {
        constructor(
            runner: NodeJS.EventEmitter,
            options: { reporterOptions: { testsuitesTitle: string; mochaFile?: string } }
        );
    }
}

declare module 'istanbul-lib-instrument' {
    export function createInstrumenter(): {
        instrumentSync(contents: string, source: string, inputSourceMap?: unknown): string;
    };
}

declare module 'istanbul-lib-coverage' {
    export interface CoverageMap {
        data: Record<string, { path: string; data: { path: string } }>;
    }
    export function createCoverageMap(data?: unknown): CoverageMap;
}

declare module 'istanbul-lib-source-maps' {
    import type { CoverageMap } from 'istanbul-lib-coverage';
    export function createSourceMapStore(): { transformCoverage(map: CoverageMap): Promise<CoverageMap> };
}

declare module 'istanbul-lib-report' {
    import type { CoverageMap } from 'istanbul-lib-coverage';
    interface Context {
        getTree(summarizer: string): { visit(report: object, context: Context): void };
    }
    export function createContext(options: { dir: string; coverageMap: CoverageMap }): Context;
}

declare module 'istanbul-reports' {
    export function create(format: string): object;
}
