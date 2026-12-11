const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'Code.js'), 'utf8');

function loadBackend() {
  const context = vm.createContext({ console, Date, JSON, Map, Set });
  vm.runInContext(source, context);
  return context;
}

test('Managers can schedule only Other Production jobs while Admins retain all due-date access', () => {
  const context = loadBackend();

  assert.equal(context.canEditDueDateForJob('Admin', { isOtherProduction: false }), true);
  assert.equal(context.canEditDueDateForJob('Manager', { isOtherProduction: true }), true);
  assert.equal(context.canEditDueDateForJob('Manager', { isOtherProduction: false }), false);
  assert.equal(context.canEditDueDateForJob('Viewer', { isOtherProduction: true }), false);
});

test('only Admin, Manager, and Viewer roles receive the Other Production queue', () => {
  const context = loadBackend();

  assert.equal(context.canViewOtherProduction('Admin'), true);
  assert.equal(context.canViewOtherProduction('Manager'), true);
  assert.equal(context.canViewOtherProduction('Viewer'), true);
  assert.equal(context.canViewOtherProduction('Costing Viewer'), false);
  assert.equal(context.canViewOtherProduction('Graphics'), false);
  assert.equal(context.canViewOtherProduction('TV'), false);
});

test('Routing, Graphics, and Paint see all calendar due dates regardless of department assignment', () => {
  const context = loadBackend();
  context.getCalendarJobs = () => [
    { jobKey: '260001', dueDate: '2026-12-10' },
    { jobKey: '260002', dueDate: '2026-12-10' },
  ];
  context.getAllTracking = () => ({
    '260002': { departments: ['Assembly'], dueOverride: '2026-12-11' },
    '260003': { dueOverride: '2026-12-14' },
  });
  context.getTrackingVersion = () => 5;
  let snapshotVersion = 2;
  context.squarecoilProductionStatusJobs_ = () => ({
    jobs: [{ jobNum: '260003' }, { jobNum: '260004' }],
    version: snapshotVersion,
  });

  for (const department of ['Routing', 'Graphics', 'Paint']) {
    const actor = { department };
    const { jobs, version } = context.getProductionJobs({}, actor);
    assert.deepEqual(Array.from(jobs, job => [job.jobKey, job.dueDate]), [
      ['260001', '2026-12-10'],
      ['260002', '2026-12-11'],
      ['260003', '2026-12-14'],
    ], department);
    assert.equal(version, context.productionJobsVersion_(actor));
    snapshotVersion++;
    assert.notEqual(version, context.productionJobsVersion_(actor));
    assert.equal(context.canEditDueDateForJob(department, jobs[2]), false);
    assert.equal(context.canAssignDepartments(department), false);
  }

  const assembly = context.getProductionJobs({}, { department: 'Assembly' });
  assert.deepEqual(Array.from(assembly.jobs, job => job.jobKey), ['260002']);
  const manager = context.getProductionJobs({}, { department: 'Manager' });
  assert.deepEqual(Array.from(manager.jobs, job => job.jobKey), ['260001', '260002', '260003', '260004']);
});
