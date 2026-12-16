const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const cp = require('node:child_process');
const ts = require(process.cwd() + '/node_modules/typescript');
const { workflowOwnerForPath, moduleForPath } = require(process.cwd() + '/packages/shared/dist');
const files = cp.execFileSync('git', ['ls-files', 'apps/api/src'], { encoding: 'utf8' }).trim().split('\n');
const routes = [],
  jobs = [],
  unresolvedRoutes = [],
  unresolvedJobs = [];
const decorators = (node) =>
  (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).flatMap(({ expression }) =>
    ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) ? [[expression.expression.text, expression.arguments]] : [],
  );
const paths = (args) => {
  if (!args.length) return [''];
  const [value] = args;
  if (ts.isStringLiteral(value)) return [value.text];
  if (ts.isArrayLiteralExpression(value) && value.elements.every(ts.isStringLiteral)) return value.elements.map((e) => e.text);
  return [];
};
for (const file of files.filter((f) => f.startsWith('apps/api/src/') && f.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(f))) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const constants = new Map();
  for (const s of src.statements.filter(ts.isVariableStatement))
    for (const v of s.declarationList.declarations)
      if (ts.isIdentifier(v.name) && v.initializer && ts.isStringLiteral(v.initializer)) constants.set(v.name.text, v.initializer.text);
  function visit(node) {
    if (ts.isClassDeclaration(node)) {
      const root = decorators(node).find(([name]) => name === 'Controller');
      if (root) {
        const prefixes = paths(root[1]);
        for (const method of node.members) {
          for (const [verb, routeArgs] of decorators(method)) {
            if (!['Get', 'Post', 'Put', 'Patch', 'Delete', 'Head', 'Options', 'All'].includes(verb)) continue;
            const suffixes = paths(routeArgs);
            if (!prefixes.length || !suffixes.length) {
              unresolvedRoutes.push({ file, method: method.name?.getText(src), verb });
              continue;
            }
            for (const prefix of prefixes) {
              for (const suffix of suffixes) {
                const route =
                  '/' +
                  [prefix, suffix]
                    .filter(Boolean)
                    .join('/')
                    .replace(/^\/+|\/+$/g, '');
                routes.push({ file, verb, route, policy: moduleForPath(route, 'api'), owner: workflowOwnerForPath(route, 'api') });
              }
            }
          }
        }
      }
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'register' &&
      /(?:^|\.)(jobs|queue)$/.test(node.expression.expression.getText(src)) &&
      node.arguments.length >= 2
    ) {
      const [arg] = node.arguments;
      const name = ts.isStringLiteral(arg) ? arg.text : ts.isIdentifier(arg) ? constants.get(arg.text) : null;
      if (name) jobs.push({ file, name, owner: workflowOwnerForPath(name, 'job') });
      else unresolvedJobs.push({ file, expression: arg.getText(src) });
    }
    ts.forEachChild(node, visit);
  }
  visit(src);
}
const residual = routes.filter((r) => r.policy === 'legacy');
const result = {
  routes: routes.length,
  legacyRoutes: residual.length,
  unknownLegacyRoutes: residual.filter((r) => !r.owner),
  unresolvedRoutes,
  jobs: jobs.length,
  unknownJobs: jobs.filter((r) => !r.owner),
  unresolvedJobs,
  explicitCompatibilityOwners: residual,
};
test('registered legacy routes and queued jobs have a workflow owner', () => {
  assert(routes.length > 0, 'No API routes were inspected');
  assert(jobs.length > 0, 'No job registrations were inspected');
  assert.deepEqual(result.unknownLegacyRoutes, []);
  assert.deepEqual(result.unresolvedRoutes, []);
  assert.deepEqual(result.unknownJobs, []);
  assert.deepEqual(result.unresolvedJobs, []);
});
if (process.env.BROKERIQ_PRINT_WORKFLOW_AUDIT === '1') console.log(JSON.stringify(result, null, 2));
