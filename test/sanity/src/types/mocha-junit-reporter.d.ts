declare module "mocha-junit-reporter" {
  export default class JUnitReporter {
    constructor(
      runner: Mocha.Runner,
      options: { reporterOptions: { mochaFile: string; outputs: boolean } },
    );
  }
}
