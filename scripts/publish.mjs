#!/usr/bin/env node
/**
 * Publish this package to the meemoo npm registry from a developer machine
 * (same script as react-admin-core-module/scripts/publish.mjs):
 * - build the package
 * - tag it "latest" when its version is >= the current latest, otherwise "release-<major>"
 * - npm publish
 *
 * Usage:
 *   npm run publish:registry
 *   npm run publish:registry -- --dry-run      build and run npm publish --dry-run (bump the version first)
 *   npm run publish:registry -- --skip-build   publish the existing dist folder
 *
 * Credentials for the registry (needs VPN access), first match wins:
 * 1. 1Password: a login item with a "username" and "password" field, read with the 1Password CLI (op).
 *    Default item: "op://meemoo/meemoo npm package registry" in the studiohyperdrive.1password.com account,
 *    override with the NEXUS_OP_ITEM and NEXUS_OP_ACCOUNT env variables, eg:
 *      NEXUS_OP_ITEM="op://Employee/nexus" NEXUS_OP_ACCOUNT=my.1password.com npm run publish:registry
 *    Needs the CLI integration enabled in the 1Password desktop app (Settings > Developer).
 *    The credentials are only written to a temporary npmrc (mode 600) that is deleted when the script exits.
 * 2. Your ~/.npmrc, eg:
 *      //do-prd-mvn-01.do.viaa.be:8081/repository/npm-viaa/:_auth=<base64 of username:password>
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REGISTRY = 'http://do-prd-mvn-01.do.viaa.be:8081/repository/npm-viaa/';
const REGISTRY_AUTH_KEY = `//${REGISTRY.replace(/^https?:\/\//, '')}:_auth`;
const NEXUS_OP_ITEM = process.env.NEXUS_OP_ITEM || 'op://meemoo/meemoo npm package registry';
const NEXUS_OP_ACCOUNT = process.env.NEXUS_OP_ACCOUNT || 'studiohyperdrive.1password.com';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const skipBuild = args.includes('--skip-build');

const run = (cmd, cmdArgs) => {
	try {
		execFileSync(cmd, cmdArgs, { stdio: 'inherit' });
	} catch {
		console.error(`\n❌ Failed: ${cmd} ${cmdArgs.join(' ')}\n`);
		process.exit(1);
	}
};
const capture = (cmd, cmdArgs) =>
	execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
const { name, version } = pkg;

// Warn about uncommitted changes (only a warning, the version comes from package.json)
try {
	const dirty = execFileSync('git', ['status', '--porcelain', '--', '.'], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
	}).trimEnd();
	if (dirty) {
		console.warn(`\n⚠️  Uncommitted changes in ${process.cwd()}:\n${dirty}\n`);
	}
} catch {
	// not a git checkout, ignore
}

// Fetch the registry credentials from 1Password and hand them to every npm call below through a temporary
// userconfig (your ~/.npmrc + the auth line), so the password never ends up in ~/.npmrc or in the process list
const loadOnePasswordCredentials = () => {
	let username;
	let password;
	try {
		username = capture('op', ['read', '--account', NEXUS_OP_ACCOUNT, `${NEXUS_OP_ITEM}/username`]);
		password = capture('op', ['read', '--account', NEXUS_OP_ACCOUNT, `${NEXUS_OP_ITEM}/password`]);
	} catch (err) {
		const reason =
			err.code === 'ENOENT'
				? '1Password CLI (op) is not installed'
				: String(err.stderr || err.message)
						.trim()
						.split('\n')[0];
		console.warn(
			`⚠️  Could not read ${NEXUS_OP_ITEM} from 1Password: ${reason}\n   Falling back to ~/.npmrc`
		);
		return;
	}
	const auth = Buffer.from(`${username}:${password}`).toString('base64');
	const homeNpmrc = join(homedir(), '.npmrc');
	const existing = existsSync(homeNpmrc) ? readFileSync(homeNpmrc, 'utf8') : '';
	const dir = mkdtempSync(join(tmpdir(), 'meemoo-publish-'));
	const userconfig = join(dir, '.npmrc');
	writeFileSync(userconfig, `${existing}\n${REGISTRY_AUTH_KEY}=${auth}\n`, { mode: 0o600 });
	process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
	process.on('SIGINT', () => process.exit(130));
	process.on('SIGTERM', () => process.exit(143));
	// npm run sets npm_config_userconfig for its children, override it so the npm calls below use the temp file
	process.env.npm_config_userconfig = userconfig;
	console.log(`Using registry credentials of ${username} from 1Password (${NEXUS_OP_ITEM})`);
};
loadOnePasswordCredentials();

// Check that we're logged in on the registry
try {
	const user = capture('npm', ['whoami', '--registry', REGISTRY]);
	console.log(`Logged in on ${REGISTRY} as ${user}`);
} catch {
	console.error(
		`\n❌ Not authenticated on ${REGISTRY}\n` +
			'Are you on the VPN? Store your nexus login in 1Password (see NEXUS_OP_ITEM in scripts/publish.mjs)\n' +
			'or add it to ~/.npmrc:\n' +
			`  ${REGISTRY_AUTH_KEY}=<base64 of username:password>\n` +
			'  (generate with: echo -n "username:password" | base64)\n'
	);
	process.exit(1);
}

// Refuse to publish a version that already exists, nexus rejects it anyway
let publishedVersions = [];
try {
	publishedVersions = JSON.parse(
		capture('npm', ['view', name, 'versions', '--json', '--registry', REGISTRY]) || '[]'
	);
} catch {
	// package not published yet
}
if ([].concat(publishedVersions).includes(version)) {
	console.error(`\n❌ ${name}@${version} is already published. Run "npm run bump" first.\n`);
	process.exit(1);
}

// Pick the dist-tag, so publishing a fix for an older major doesn't take over "latest"
let latestVersion = '0.0.0';
try {
	latestVersion =
		capture('npm', ['view', name, 'dist-tags.latest', '--registry', REGISTRY]) || '0.0.0';
} catch {
	// no latest tag yet
}
const parse = (v) => (v || '0.0.0').split('-')[0].split('.').map(Number);
const [cur, latest] = [parse(version), parse(latestVersion)];
const cmp = cur[0] - latest[0] || cur[1] - latest[1] || cur[2] - latest[2];
const tag = cmp >= 0 ? 'latest' : `release-${cur[0]}`;

if (!skipBuild) {
	console.log(`\nBuilding ${name}@${version}`);
	run('npm', ['run', 'build']);
}

console.log(
	`\nPublishing ${name}@${version} with tag "${tag}" (current latest: ${latestVersion})${dryRun ? ' [dry run]' : ''}`
);
run('npm', ['publish', '--registry', REGISTRY, '--tag', tag, ...(dryRun ? ['--dry-run'] : [])]);

console.log(`\n✅ ${dryRun ? 'Dry run done for' : 'Published'} ${name}@${version} (${tag})`);
