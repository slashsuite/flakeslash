# Glossary

The domain language of FlakeSlash: one word per idea, so docs and code say the same thing. Each term is
defined once. A new or changed term goes here.

## FlakeSlash

**Flake**:
A CI job that failed and passed on the same commit, proven by the pass and fail record alone.
_Avoid_: test flake, job flake

**Suspect**:
A failure that looks like a flake by a looser pattern but is not proven. It never counts in the flake rate.

**Flake candidate**:
A flake or a suspect: the only issues that get ranked.

**Flake rate**:
Flaky commits out of the commits that ran the test, over the last 30 days.

**Failure**:
One record of something that broke, with its kind.

**Issue**:
A group of failures across repos that share one cause.

**Catalogue**:
The set of all issues.

**Signature**:
A text pattern that joins a log to a known issue without a model call.

**Excerpt**:
The redacted slice of a log around a failure: the only log text kept.
_Avoid_: snippet

**Provider**:
The CI system a run came from (GitHub Actions, CircleCI, Jenkins).

**Runner**:
The kind of machine a job ran on (GitHub-hosted, Depot, self-hosted).

**Attempt**:
One try of a CI run; a re-run makes a new attempt.
_Avoid_: retry, rerun
