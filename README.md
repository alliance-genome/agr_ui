# Alliance of Genome Resources UI

Frontend code for the Alliance of Genome Resources website.

---

## Overview

This repo utilizes these technologies:

- [vite](https://vite.dev/) - bundler/compiler
- [npm](https://www.npmjs.com/) - package manager
- [react (JS & TS)](https://reactjs.org/) - framework
- [react-router](https://reactrouter.com/home) - routing
- [scss (w/modules)](https://sass-lang.com/), [bootstrap](https://getbootstrap.com/), [reactstrap](https://reactstrap.github.io), [emotion](https://emotion.sh/docs/styled) - styling
- [react testing library](https://testing-library.com/docs/react-testing-library/intro), [jest](https://jestjs.io/) - testing
- [redux](https://redux.js.org/), [context](https://react.dev/reference/react/useContext), [immutable](https://immutable-js.github.io/immutable-js/) - state management
- [tanstack query (formerly react query)](https://tanstack.com/query/v3/docs/react/overview) - http/async request handling
- [prettier](https://prettier.io/) - code formatting

## Installation

1. This repo depends on nvm to manage Node.js versions. [Follow these instructions](https://github.com/nvm-sh/nvm#installing-and-updating) to install nvm.
2. Run: `npm run local-init`
   - **Note**: If you are switching to a branch that uses vite from a branch that uses create react app or vise vesa, it is wise to run `rm -rf node_modules` (from the repo's root directory) first to avoid package version conflicts.
   - You may run into an issue with an "nvm: command not found" error, in that case, you can run these commands manually:
     - `nvm install`
     - `npm install`
     - `npm run generators`
3. You can now run the project locally in one of the following ways:
   - `npm start`: when you have the API running locally
   - `npm run start:stage`: to connect to the stage API
   - `API_URL=[CUSTOM_URL_HERE] npm start`: for connecting to a custom API URL
4. Navigate to `localhost:3000` (or whichever port number is displayed in the console) to view the site

## Build

To build an app or lib for production and to also to build the resource descriptors file when running locally:

```bash
npm run build
```

## Tests

Execute tests:

```bash
make test
```

## Prettier Formatting

Fix code formatting using Prettier:

```bash
make pretty
```

## AWS - Feature Branch Previews

Provides a way to verify a story on a branch preview before merging into `stage`. Once the branch is merged and deleted, the branch preview is automatically deleted.

#### _AWS_

Browse to https://us-east-1.console.aws.amazon.com/amplify/home?region=us-east-1#/

Click on the 'agr-ui-stage' View App button

Look for your feature/SCRUM branch and copy its Amplify preview URL.

Note: `stage.alliancegenome.org` is fronted by an Alliance-owned CloudFront distribution with Lambda@Edge Cognito authentication (`cdk/stage-auth-edge/index.mjs`, 90-day refresh sessions via `auth.alliancegenome.org`). Required SSM parameters in `us-east-1`: `/agr-ui-stage/edge-auth-client-id` (managed by CDK), `/agr-ui-stage/origin-verify-secret`, and `/agr-ui-stage/test-bypass-token`. Rewrite targets that are themselves behind CloudFront (JBrowse 2, the WormBase viewers, SPELL, Gene List Explorer) must also be listed in `cdk/stage-auth-edge/direct-routes.json`, otherwise they return 403 on stage.
