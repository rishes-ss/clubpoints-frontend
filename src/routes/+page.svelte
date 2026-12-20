<script lang="ts">
    import { onMount } from 'svelte';
    import type { Auth0Client } from '@auth0/auth0-spa-js';
    import { initializeAuth } from '../lib/auth';
    import { api } from '../lib/api';

    type Member = {
        id: string;
        firstName: string;
        lastName: string;
        email: string;
        team: string;
        role: string;
        points: number;
        targetPoints: number;
    };

    type Job = {
        id: string;
        title: string;
        description: string;
        location: string;
        startTime: string;
        endTime: string;
        cancellationDeadline: string;
        points: number;
        requiredMembers: number;
    };

    type Assignment = {
        id: string;
        memberId: string;
        jobId: string;
        status: string;
        pointsAwarded: boolean;
    };

    type ReplacementRequest = {
        id: string;
        assignmentId: string;
        requestedBy: string;
        message: string;
        status: string;
        createdAt: string;
    };

    type ClubComment = {
        id: string;
        memberId: string;
        message: string;
        createdAt: string;
    };

    let auth0 = $state.raw<Auth0Client | null>(null);
    let member = $state<Member | null>(null);
    let members = $state<Member[]>([]);
    let jobs = $state<Job[]>([]);
    let assignments = $state<Assignment[]>([]);
    let requests = $state<ReplacementRequest[]>([]);
    let comments = $state<ClubComment[]>([]);

    let loading = $state(true);
    let busy = $state(false);
    let error = $state('');
    let success = $state('');
    let tab = $state('dashboard');

    let recommendation = $state('');
    let aiLoading = $state(false);
    let aiError = $state('');

    let selectedRequest = $state('');
    let commentMessage = $state('');
    let replacementMessage = $state('');
    let replacementAssignment = $state('');

    let selectedMember = $state('');
    let selectedJob = $state('');
    let editingJob = $state('');

    let jobForm = $state({
        title: '',
        description: '',
        location: '',
        startTime: '',
        endTime: '',
        cancellationDeadline: '',
        points: 2,
        requiredMembers: 1
    });

    let memberForm = $state({
        firstName: '',
        lastName: '',
        email: '',
        team: ''
    });

    const statusLabels: Record<string, string> = {
        ASSIGNED: 'Zugewiesen',
        CANCELLED: 'Abgesagt',
        REPLACEMENT_REQUESTED: 'Ersatz gesucht',
        REPLACED: 'Ersetzt',
        COMPLETED: 'Abgeschlossen',
        NO_SHOW: 'Nicht erschienen',
        OPEN: 'Offen',
        ACCEPTED: 'Übernommen',
        EXPIRED: 'Abgelaufen'
    };

    async function call<T>(
        path: string,
        method = 'GET',
        data?: unknown
    ): Promise<T> {
        if (!auth0) {
            throw new Error('Nicht angemeldet.');
        }

        const token = await auth0.getTokenSilently();

        if (!token) {
            throw new Error('Kein Access Token erhalten.');
        }

        return api<T>(path, token, method, data);
    }

    onMount(async () => {
        try {
            auth0 = await initializeAuth();

            const params = new URLSearchParams(window.location.search);

            if (params.has('code') && params.has('state')) {
                await auth0.handleRedirectCallback();

                window.history.replaceState(
                    {},
                    document.title,
                    window.location.pathname
                );
            }

            if (await auth0.isAuthenticated()) {
                await loadData();
            }
        } catch (e) {
            error = e instanceof Error
                ? e.message
                : 'Ein Fehler ist aufgetreten.';
        } finally {
            loading = false;
        }
    });

    async function loadData() {
        member = await call<Member>('/api/members/me');
        jobs = await call<Job[]>('/api/jobs');

        if (member.role === 'ADMIN') {
            members = await call<Member[]>('/api/members');
            assignments = await call<Assignment[]>('/api/assignments');
            requests = await call<ReplacementRequest[]>(
                '/api/replacement-requests'
            );
        } else {
            assignments = await call<Assignment[]>(
                `/api/assignments/member/${member.id}`
            );

            requests = await call<ReplacementRequest[]>(
                '/api/replacement-requests/open'
            );
        }
    }

    async function loadRecommendation() {
        if (aiLoading) return;

        aiLoading = true;
        aiError = '';
        recommendation = '';

        try {
            const result = await call<{ recommendation: string }>(
                '/api/recommendations/me'
            );

            recommendation = result.recommendation.replace(/\*\*/g, '');
        } catch {
            aiError = 'Die KI-Empfehlung ist momentan nicht verfügbar.';
        } finally {
            aiLoading = false;
        }
    }

    async function perform(
        action: () => Promise<unknown>,
        message: string
    ) {
        if (busy) return;

        busy = true;
        error = '';
        success = '';

        try {
            await action();
            success = message;
            await loadData();
        } catch (e) {
            error = e instanceof Error
                ? e.message
                : 'Aktion fehlgeschlagen.';
        } finally {
            busy = false;
        }
    }

    async function login() {
        await auth0?.loginWithRedirect({
            authorizationParams: {
                prompt: 'login'
            }
        });
    }

    async function logout() {
        await auth0?.logout({
            logoutParams: {
                returnTo: window.location.origin
            }
        });
    }

    function jobName(id: string) {
        return jobs.find(j => j.id === id)?.title
            ?? 'Unbekannter Einsatz';
    }

    function memberName(id: string) {
        if (member?.id === id) {
            return `${member.firstName} ${member.lastName}`;
        }

        const person = members.find(m => m.id === id);

        return person
            ? `${person.firstName} ${person.lastName}`
            : 'Vereinsmitglied';
    }

    function formatDate(value?: string) {
        if (!value) return '–';

        const date = new Date(value);

        return Number.isNaN(date.getTime())
            ? value
            : date.toLocaleString('de-CH');
    }

    function cancelAssignment(id: string) {
        if (!window.confirm('Einsatz wirklich absagen?')) return;

        return perform(
            () => call(`/api/assignments/${id}/cancel`, 'PUT'),
            'Einsatz wurde abgesagt.'
        );
    }

    async function createReplacement() {
        if (!replacementAssignment || !replacementMessage.trim()) {
            error = 'Bitte eine Nachricht eingeben.';
            return;
        }

        await perform(async () => {
            await call('/api/replacement-requests', 'POST', {
                assignmentId: replacementAssignment,
                message: replacementMessage
            });

            replacementAssignment = '';
            replacementMessage = '';
        }, 'Ersatzanfrage wurde erstellt.');
    }

    function acceptReplacement(id: string) {
        if (!member) return;

        const memberId = member.id;

        if (!window.confirm('Diesen Einsatz übernehmen?')) return;

        return perform(
            () => call(
                `/api/replacement-requests/${id}/accept`,
                'PUT',
                { memberId }
            ),
            'Einsatz wurde übernommen.'
        );
    }

    async function openComments(id: string) {
        selectedRequest = id;
        comments = [];
        error = '';

        try {
            comments = await call<ClubComment[]>(
                `/api/replacement-requests/${id}/comments`
            );
        } catch (e) {
            error = e instanceof Error
                ? e.message
                : 'Kommentare konnten nicht geladen werden.';
        }
    }

    async function createComment() {
        if (!member || !selectedRequest || !commentMessage.trim()) {
            return;
        }

        const memberId = member.id;
        const requestId = selectedRequest;

        await perform(async () => {
            await call(
                `/api/replacement-requests/${requestId}/comments`,
                'POST',
                {
                    memberId,
                    message: commentMessage
                }
            );

            commentMessage = '';
            await openComments(requestId);
        }, 'Kommentar wurde gespeichert.');
    }

    function resetJobForm() {
        editingJob = '';

        jobForm = {
            title: '',
            description: '',
            location: '',
            startTime: '',
            endTime: '',
            cancellationDeadline: '',
            points: 2,
            requiredMembers: 1
        };
    }

    async function saveJob() {
        await perform(async () => {
            const data = { ...jobForm };

            if (editingJob) {
                await call(`/api/jobs/${editingJob}`, 'PUT', data);
            } else {
                await call('/api/jobs', 'POST', data);
            }

            resetJobForm();
        }, 'Einsatz wurde gespeichert.');
    }

    function editJob(job: Job) {
        editingJob = job.id;

        jobForm = {
            title: job.title,
            description: job.description ?? '',
            location: job.location ?? '',
            startTime: job.startTime.slice(0, 16),
            endTime: job.endTime.slice(0, 16),
            cancellationDeadline: job.cancellationDeadline.slice(0, 16),
            points: job.points,
            requiredMembers: job.requiredMembers
        };
    }

    async function assignMember() {
        if (!selectedMember || !selectedJob) {
            error = 'Bitte Mitglied und Einsatz auswählen.';
            return;
        }

        await perform(
            () => call('/api/assignments', 'POST', {
                memberId: selectedMember,
                jobId: selectedJob
            }),
            'Mitglied wurde zugewiesen.'
        );
    }

    function finishAssignment(id: string) {
        return perform(
            () => call(`/api/assignments/${id}/complete`, 'PUT'),
            'Einsatz abgeschlossen und Punkte verbucht.'
        );
    }

    function markNoShow(id: string) {
        return perform(
            () => call(`/api/assignments/${id}/no-show`, 'PUT'),
            'Nicht erschienen wurde vermerkt.'
        );
    }

    async function createMember() {
        await perform(async () => {
            await call('/api/members', 'POST', {
                ...memberForm
            });

            memberForm = {
                firstName: '',
                lastName: '',
                email: '',
                team: ''
            };
        }, 'Mitglied wurde erstellt.');
    }
</script>

<svelte:head>
    <title>ClubPoints</title>
    <meta name="description"
        content="Digitale Vereinseinsätze und Punkteverwaltung." />
</svelte:head>

<header>
    <div class="brand">
        <span class="brand-mark" aria-hidden="true">CP</span>
        <h2>Club<span>Points</span></h2>
    </div>

    {#if member}
        <div class="profile">
            <span class="role">
                {member.role === 'ADMIN' ? 'ADMIN' : 'MITGLIED'}
            </span>

            <span>{member.firstName} {member.lastName}</span>

            <button onclick={logout}>Abmelden</button>
        </div>
    {/if}
</header>

{#if loading}

    <main>
        <p>ClubPoints wird geladen...</p>
    </main>

{:else if !member}

    <main>
        <section class="login-card">
            <div class="login-logo">CP</div>

            <h1>Willkommen bei ClubPoints</h1>

            <p class="muted">
                Deine Vereinseinsätze und Punkte an einem Ort.
            </p>

            {#if error}
                <p class="error">{error}</p>
            {/if}

            <button onclick={login} disabled={!auth0}>
                Anmelden
            </button>
        </section>
    </main>

{:else}

    <nav aria-label="Hauptnavigation">
        <button class:active={tab === 'dashboard'}
            onclick={() => tab = 'dashboard'}>
            Übersicht
        </button>

        <button class:active={tab === 'assignments'}
            onclick={() => tab = 'assignments'}>
            {member.role === 'ADMIN'
                ? 'Zuweisungen'
                : 'Meine Einsätze'}
        </button>

        <button class:active={tab === 'replacements'}
            onclick={() => tab = 'replacements'}>
            Ersatzbörse
        </button>

        {#if member.role === 'ADMIN'}

            <button class:active={tab === 'jobs'}
                onclick={() => tab = 'jobs'}>
                Einsatzverwaltung
            </button>

            <button class:active={tab === 'members'}
                onclick={() => tab = 'members'}>
                Mitglieder
            </button>

        {/if}
    </nav>

    <main>

        {#if error}
            <div class="error">{error}</div>
        {/if}

        {#if success}
            <div class="success">{success}</div>
        {/if}

        {#if busy}
            <p class="muted">Aktion wird verarbeitet...</p>
        {/if}

        {#if tab === 'dashboard'}

            <div class="dashboard-intro">
                <div>
                    <h1>Willkommen, {member.firstName}!</h1>
                    <p class="muted">
                        Deine Übersicht über Einsätze und Vereinspunkte.
                    </p>
                </div>

                <span class="team-chip">
                    {member.team} ·
                    {member.role === 'ADMIN' ? 'Admin' : 'Mitglied'}
                </span>
            </div>

            <div class="cards">

                <article class="stat-card stat-primary">
                    <p>Gesammelte Punkte</p>
                    <strong>{member.points}<small> Pkt.</small></strong>
                </article>

                <article class="stat-card">
                    <p>Jahresziel</p>
                    <strong>{member.targetPoints}<small> Pkt.</small></strong>
                </article>

                <article class="stat-card stat-remaining">
                    <p>Fehlende Punkte</p>
                    <strong>
                        {Math.max(0, member.targetPoints - member.points)}
                    </strong>
                </article>

                <article class="stat-card stat-amount">
                    <p>Offener Zielbetrag</p>
                    <strong>
                        CHF {Math.max(
                            0, member.targetPoints - member.points
                        ) * 20}
                    </strong>
                </article>

            </div>

            <div class="dashboard-split">

                <section class="progress-card">

                    <div class="section-heading">
                        <h2>Mein Punktefortschritt</h2>

                        <span class="percentage">
                            {Math.min(
                                100,
                                Math.max(
                                    0,
                                    Math.round(
                                        member.points /
                                        Math.max(1, member.targetPoints) * 100
                                    )
                                )
                            )}%
                        </span>
                    </div>

                    <progress
                        aria-label="Fortschritt zum Jahresziel"
                        value={Math.min(
                            Math.max(0, member.points),
                            Math.max(1, member.targetPoints)
                        )}
                        max={Math.max(1, member.targetPoints)}>
                    </progress>

                    <p class="muted">
                        {member.points} von {member.targetPoints} Punkten
                    </p>

                </section>

                <section class="ai-card">

                    <div class="section-heading">
                        <h2>KI-Einsatzempfehlung</h2>
                        <span class="ai-label">KI</span>
                    </div>

                    <p class="muted">
                        Erhalte eine persönliche Empfehlung, mit welchen
                        verfügbaren Einsätzen du dein Jahresziel erreichen kannst.
                    </p>

                    <button
                        onclick={loadRecommendation}
                        disabled={aiLoading}>

                        {aiLoading
                            ? 'Empfehlung wird erstellt...'
                            : 'KI-Empfehlung erstellen'}

                    </button>

                    {#if aiError}
                        <p class="error" role="alert">{aiError}</p>
                    {/if}

                    {#if recommendation}

                        <div class="ai-recommendation" role="status">
                            {recommendation}
                        </div>

                        <p class="muted">
                            KI-generierte Empfehlung. Die endgültige
                            Zuweisung erfolgt durch den Administrator.
                        </p>

                    {/if}

                </section>

            </div>

            <section class="jobs-overview">

                <h2>Einsätze im Verein</h2>

                {#each jobs as job}

                    <div class="item">

                        <h3>{job.title}</h3>

                        <p>{job.description}</p>

                        <p class="muted">
                            {job.location} · {formatDate(job.startTime)}
                        </p>

                        <span class="tag">{job.points} Punkte</span>

                    </div>

                {:else}

                    <p class="muted">
                        Aktuell sind keine Einsätze vorhanden.
                    </p>

                {/each}

            </section>

        {:else if tab === 'assignments'}

            <h1>
                {member.role === 'ADMIN'
                    ? 'Zuweisungen verwalten'
                    : 'Meine Einsätze'}
            </h1>

            {#if member.role === 'ADMIN'}

                <section>

                    <h2>Mitglied einem Einsatz zuweisen</h2>

                    <div class="form-grid">

                        <label>Mitglied

                            <select bind:value={selectedMember}>
                                <option value="">Bitte auswählen</option>

                                {#each members as m}
                                    <option value={m.id}>
                                        {m.firstName} {m.lastName}
                                    </option>
                                {/each}

                            </select>

                        </label>

                        <label>Einsatz

                            <select bind:value={selectedJob}>
                                <option value="">Bitte auswählen</option>

                                {#each jobs as j}
                                    <option value={j.id}>{j.title}</option>
                                {/each}

                            </select>

                        </label>

                    </div>

                    <button onclick={assignMember} disabled={busy}>
                        Zuweisen
                    </button>

                </section>

            {/if}

            {#each assignments as assignment}

                <section>

                    <div class="section-heading">

                        <h2>{jobName(assignment.jobId)}</h2>

                        <span class="tag" data-status={assignment.status}>
                            {statusLabels[assignment.status]
                                ?? assignment.status}
                        </span>

                    </div>

                    {#if member.role === 'ADMIN'}
                        <p>{memberName(assignment.memberId)}</p>
                    {/if}

                    <p class="muted">
                        Einsatzbeginn:
                        {formatDate(
                            jobs.find(j => j.id === assignment.jobId)
                                ?.startTime
                        )}
                    </p>

                    <p class="muted">
                        Absagefrist:
                        {formatDate(
                            jobs.find(j => j.id === assignment.jobId)
                                ?.cancellationDeadline
                        )}
                    </p>

                    <div class="actions">

                        {#if assignment.status === 'ASSIGNED'}

                            {#if member.role === 'ADMIN'
                                || assignment.memberId === member.id}

                                <button class="secondary"
                                    disabled={busy}
                                    onclick={() => cancelAssignment(assignment.id)}>
                                    Absagen
                                </button>

                                <button disabled={busy}
                                    onclick={() => {
                                        replacementAssignment = assignment.id;
                                        replacementMessage = '';
                                    }}>
                                    Ersatz suchen
                                </button>

                            {/if}

                        {/if}

                        {#if member.role === 'ADMIN'
                            && ['ASSIGNED', 'REPLACEMENT_REQUESTED']
                                .includes(assignment.status)}

                            <button disabled={busy}
                                onclick={() => finishAssignment(assignment.id)}>
                                Abschliessen
                            </button>

                            <button class="danger"
                                disabled={busy}
                                onclick={() => markNoShow(assignment.id)}>
                                Nicht erschienen
                            </button>

                        {/if}

                    </div>

                    {#if replacementAssignment === assignment.id}

                        <textarea
                            bind:value={replacementMessage}
                            placeholder="Warum suchst du Ersatz?"
                            maxlength="1000">
                        </textarea>

                        <button
                            onclick={createReplacement}
                            disabled={busy}>
                            Anfrage veröffentlichen
                        </button>

                        <button class="secondary"
                            onclick={() => replacementAssignment = ''}>
                            Schliessen
                        </button>

                    {/if}

                </section>

            {:else}

                <section>Keine Einsätze vorhanden.</section>

            {/each}

        {:else if tab === 'replacements'}

            <h1>Ersatzbörse</h1>

            <p class="muted">
                Hier können Vereinseinsätze übernommen werden.
            </p>

            {#each requests as request}

                <section>

                    <div class="section-heading">

                        <h2>Ersatzanfrage</h2>

                        <span class="tag" data-status={request.status}>
                            {statusLabels[request.status] ?? request.status}
                        </span>

                    </div>

                    <p>{request.message}</p>

                    <p class="muted">{formatDate(request.createdAt)}</p>

                    {#if member.role === 'ADMIN'}
                        <p>Anfrage von {memberName(request.requestedBy)}</p>
                    {/if}

                    <div class="actions">

                        {#if request.status === 'OPEN'
                            && request.requestedBy !== member.id}

                            <button disabled={busy}
                                onclick={() => acceptReplacement(request.id)}>
                                Einsatz übernehmen
                            </button>

                        {/if}

                        <button class="secondary"
                            onclick={() => openComments(request.id)}>
                            Kommentare
                        </button>

                    </div>

                    {#if selectedRequest === request.id}

                        <div class="comments">

                            <h3>Kommentare</h3>

                            {#each comments as comment}

                                <div class="item">

                                    <strong>
                                        {memberName(comment.memberId)}
                                    </strong>

                                    <p>{comment.message}</p>

                                    <small class="muted">
                                        {formatDate(comment.createdAt)}
                                    </small>

                                </div>

                            {:else}

                                <p class="muted">Noch keine Kommentare.</p>

                            {/each}

                            <textarea
                                bind:value={commentMessage}
                                placeholder="Kommentar schreiben..."
                                maxlength="1000">
                            </textarea>

                            <button
                                onclick={createComment}
                                disabled={busy}>
                                Kommentar senden
                            </button>

                            <button class="secondary"
                                onclick={() => selectedRequest = ''}>
                                Schliessen
                            </button>

                        </div>

                    {/if}

                </section>

            {:else}

                <section>
                    Aktuell sind keine Ersatzanfragen vorhanden.
                </section>

            {/each}

        {:else if tab === 'jobs' && member.role === 'ADMIN'}

            <h1>Einsatzverwaltung</h1>

            <section>

                <h2>{editingJob ? 'Einsatz bearbeiten' : 'Neuer Einsatz'}</h2>

                <form onsubmit={(e) => {
                    e.preventDefault();
                    saveJob();
                }}>

                    <div class="form-grid">

                        <label>Titel
                            <input bind:value={jobForm.title} required />
                        </label>

                        <label>Ort
                            <input bind:value={jobForm.location} required />
                        </label>

                        <label>Beginn
                            <input type="datetime-local"
                                bind:value={jobForm.startTime} required />
                        </label>

                        <label>Ende
                            <input type="datetime-local"
                                bind:value={jobForm.endTime} required />
                        </label>

                        <label>Absagefrist
                            <input type="datetime-local"
                                bind:value={jobForm.cancellationDeadline}
                                required />
                        </label>

                        <label>Punkte
                            <input type="number" min="1"
                                bind:value={jobForm.points} required />
                        </label>

                        <label>Benötigte Mitglieder
                            <input type="number" min="1"
                                bind:value={jobForm.requiredMembers} required />
                        </label>

                    </div>

                    <label>Beschreibung
                        <textarea bind:value={jobForm.description}></textarea>
                    </label>

                    <div class="actions">

                        <button type="submit" disabled={busy}>
                            Einsatz speichern
                        </button>

                        {#if editingJob}
                            <button type="button"
                                class="secondary"
                                onclick={resetJobForm}>
                                Abbrechen
                            </button>
                        {/if}

                    </div>

                </form>

            </section>

            {#each jobs as job}

                <section>

                    <div class="section-heading">
                        <h2>{job.title}</h2>
                        <span class="tag">{job.points} Punkte</span>
                    </div>

                    <p>{job.description}</p>

                    <p class="muted">
                        {job.location} · {formatDate(job.startTime)}
                    </p>

                    <p>{job.requiredMembers} benötigte Mitglieder</p>

                    <button onclick={() => editJob(job)}>
                        Bearbeiten
                    </button>

                </section>

            {/each}

        {:else if tab === 'members' && member.role === 'ADMIN'}

            <h1>Mitgliederverwaltung</h1>

            <section>

                <h2>Mitglied erstellen</h2>

                <form onsubmit={(e) => {
                    e.preventDefault();
                    createMember();
                }}>

                    <div class="form-grid">

                        <label>Vorname
                            <input bind:value={memberForm.firstName} required />
                        </label>

                        <label>Nachname
                            <input bind:value={memberForm.lastName} required />
                        </label>

                        <label>E-Mail
                            <input type="email"
                                bind:value={memberForm.email} required />
                        </label>

                        <label>Mannschaft
                            <input bind:value={memberForm.team} required />
                        </label>

                    </div>

                    <button type="submit" disabled={busy}>
                        Mitglied erstellen
                    </button>

                </form>

            </section>

            <section class="table-wrap">

                <table>

                    <thead>
                        <tr>
                            <th>Name</th>
                            <th>E-Mail</th>
                            <th>Mannschaft</th>
                            <th>Rolle</th>
                            <th>Punkte</th>
                            <th>Ziel</th>
                        </tr>
                    </thead>

                    <tbody>

                        {#each members as m}

                            <tr>
                                <td>{m.firstName} {m.lastName}</td>
                                <td>{m.email}</td>
                                <td>{m.team}</td>
                                <td>{m.role}</td>
                                <td>{m.points}</td>
                                <td>{m.targetPoints}</td>
                            </tr>

                        {/each}

                    </tbody>

                </table>

            </section>

        {/if}

    </main>

{/if}

<style>
    :global(*) {
        box-sizing: border-box;
    }

    :global(body) {
        margin: 0;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        background: #f3f6f5;
        color: #17352b;
        line-height: 1.5;
    }

    header {
        padding: 16px max(5%, 20px);
        background: #12372c;
        color: white;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        flex-wrap: wrap;
        min-height: 76px;
    }

    .brand {
        display: flex;
        align-items: center;
        gap: 11px;
    }

    .brand-mark {
        display: grid;
        place-items: center;
        width: 39px;
        height: 39px;
        border-radius: 11px;
        background: #a6edc0;
        color: #12372c;
        font-size: 14px;
        font-weight: 800;
        letter-spacing: -0.5px;
    }

    header h2 {
        margin: 0;
        font-size: 23px;
        letter-spacing: -0.8px;
    }

    header h2 span {
        color: #a6edc0;
    }

    .profile,
    .actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
    }

    .profile {
        font-size: 14px;
    }

    .profile button {
        background: #ffffff17;
        border-color: #ffffff40;
    }

    .role {
        background: #ffffff16;
        border: 1px solid #ffffff28;
        padding: 5px 9px;
        border-radius: 6px;
        color: #b8f1d0;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.25px;
    }

    nav {
        background: white;
        border-bottom: 1px solid #dbe6e0;
        padding: 10px max(5%, 20px);
        display: flex;
        gap: 5px;
        flex-wrap: wrap;
        position: sticky;
        top: 0;
        z-index: 5;
        box-shadow: 0 2px 10px #17352b06;
    }

    nav button {
        background: transparent;
        color: #52665c;
        padding: 10px 16px;
    }

    nav button.active {
        background: #e1f3e8;
        color: #116344;
    }

    nav button:hover {
        background: #edf5f0;
        filter: none;
    }

    main {
        max-width: 1200px;
        margin: 34px auto;
        padding: 0 24px 48px;
    }

    h1 {
        font-size: clamp(25px, 3vw, 34px);
        line-height: 1.18;
        letter-spacing: -1px;
        margin: 0 0 12px;
    }

    h2 {
        font-size: 19px;
        letter-spacing: -0.35px;
        line-height: 1.3;
        margin: 0 0 14px;
    }

    h3 {
        font-size: 17px;
        margin: 0 0 9px;
    }

    p {
        margin: 8px 0 14px;
    }

    .muted {
        color: #5e7167;
        font-size: 14px;
    }

    .dashboard-intro {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        flex-wrap: wrap;
        margin-bottom: 22px;
    }

    .dashboard-intro p {
        margin: 0;
    }

    .team-chip {
        border: 1px solid #d5e4dc;
        background: #fff;
        color: #3f6552;
        border-radius: 100px;
        padding: 8px 13px;
        font-size: 13px;
        font-weight: 600;
    }

    button {
        padding: 10px 16px;
        background: #18794e;
        color: white;
        border: 1px solid transparent;
        border-radius: 9px;
        cursor: pointer;
        font: inherit;
        font-size: 14px;
        font-weight: 650;
        transition: background 0.15s ease,
            box-shadow 0.15s ease,
            filter 0.15s ease;
    }

    button:hover {
        filter: brightness(0.93);
    }

    button:focus-visible,
    input:focus-visible,
    select:focus-visible,
    textarea:focus-visible {
        outline: 3px solid #76c69a;
        outline-offset: 2px;
    }

    button:disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }

    .secondary {
        background: #edf4f0;
        border-color: #dce9e1;
        color: #274a36;
    }

    .danger {
        background: #ad3939;
    }

    section,
    article {
        background: white;
        border: 1px solid #dce7e1;
        border-radius: 16px;
        padding: 24px;
        margin-bottom: 18px;
        box-shadow: 0 3px 12px #17352b06;
    }

    .login-card {
        max-width: 500px;
        margin: 80px auto;
        text-align: center;
        padding: 48px 30px;
        box-shadow: 0 12px 40px #17352b12;
    }

    .login-logo {
        display: grid;
        place-items: center;
        margin: 0 auto 24px;
        width: 65px;
        height: 65px;
        background: #166747;
        color: white;
        border-radius: 18px;
        font-weight: 800;
        font-size: 24px;
    }

    .login-card button {
        min-width: 150px;
        margin-top: 12px;
    }

    .cards {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 15px;
        margin-bottom: 18px;
    }

    .stat-card {
        position: relative;
        min-width: 0;
        margin: 0;
        padding: 20px;
        border-top: 3px solid #a4c7b3;
    }

    .stat-card p {
        color: #5e7167;
        font-size: 13px;
        font-weight: 600;
        margin: 0 0 12px;
    }

    .stat-card strong {
        font-size: clamp(24px, 2.5vw, 32px);
        color: #176345;
        font-weight: 750;
        letter-spacing: -1px;
        overflow-wrap: anywhere;
    }

    .stat-card small {
        color: #4b725d;
        font-size: 13px;
        letter-spacing: 0;
        font-weight: 600;
    }

    .stat-primary {
        background: #166747;
        border-color: #166747;
    }

    .stat-primary strong,
    .stat-primary small {
        color: white;
    }

    .stat-primary p {
        color: #d8f4e5;
    }

    .stat-remaining {
        border-top-color: #d0984a;
    }

    .stat-remaining strong {
        color: #84531c;
    }

    .stat-amount {
        border-top-color: #6b9c85;
    }

    .dashboard-split {
        display: grid;
        grid-template-columns:
            minmax(0, 1fr) minmax(0, 1.25fr);
        gap: 18px;
        align-items: start;
    }

    .section-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 14px;
        flex-wrap: wrap;
    }

    .section-heading h2 {
        margin: 0;
    }

    .percentage {
        font-size: 24px;
        font-weight: 750;
        color: #18794e;
        letter-spacing: -0.8px;
    }

    progress {
        display: block;
        width: 100%;
        height: 13px;
        border: 0;
        border-radius: 100px;
        overflow: hidden;
        accent-color: #18794e;
        background: #e7efea;
        margin: 18px 0 12px;
        appearance: none;
    }

    progress::-webkit-progress-bar {
        background: #e7efea;
        border-radius: 100px;
    }

    progress::-webkit-progress-value {
        background: linear-gradient(
            90deg,
            #18794e,
            #47b77e
        );
        border-radius: 100px;
    }

    progress::-moz-progress-bar {
        background: #18794e;
        border-radius: 100px;
    }

    .ai-card {
        background: #f2fbf5;
        border-color: #c9e8d5;
    }

    .ai-label {
        background: #d7efe1;
        color: #1b6748;
        border-radius: 7px;
        padding: 4px 9px;
        font-size: 12px;
        font-weight: 750;
    }

    .ai-card .muted {
        margin-bottom: 15px;
    }

    .ai-recommendation {
        background: white;
        border: 1px solid #cfe7d7;
        padding: 18px;
        margin-top: 18px;
        border-radius: 10px;
        line-height: 1.65;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 14px;
    }

    .jobs-overview h2 {
        padding-bottom: 14px;
        border-bottom: 1px solid #e2eae4;
    }

    .item {
        padding: 16px 0;
        border-bottom: 1px solid #e2eae4;
        overflow-wrap: anywhere;
    }

    .item:last-child {
        border-bottom: 0;
        padding-bottom: 0;
    }

    .tag {
        display: inline-flex;
        align-items: center;
        background: #e1f1e6;
        color: #16613d;
        padding: 5px 10px;
        border-radius: 100px;
        font-size: 12px;
        font-weight: 650;
    }

    .tag[data-status="ASSIGNED"] {
        background: #e0ebfa;
        color: #244c85;
    }

    .tag[data-status="OPEN"],
    .tag[data-status="REPLACEMENT_REQUESTED"] {
        background: #fff0d4;
        color: #88570f;
    }

    .tag[data-status="CANCELLED"],
    .tag[data-status="EXPIRED"] {
        background: #e9eeeb;
        color: #53635b;
    }

    .tag[data-status="NO_SHOW"] {
        background: #fce6e5;
        color: #9b2c2c;
    }

    .tag[data-status="COMPLETED"],
    .tag[data-status="ACCEPTED"],
    .tag[data-status="REPLACED"] {
        background: #dff3e7;
        color: #16613d;
    }

    .actions {
        margin-top: 16px;
    }

    .form-grid {
        display: grid;
        grid-template-columns:
            repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
    }

    label {
        display: block;
        font-weight: 650;
        margin-bottom: 14px;
        font-size: 14px;
    }

    input,
    textarea,
    select {
        display: block;
        width: 100%;
        margin-top: 8px;
        padding: 11px 12px;
        font: inherit;
        font-weight: normal;
        color: #17352b;
        border: 1px solid #cbdcd2;
        border-radius: 8px;
        background: #fff;
    }

    textarea {
        min-height: 90px;
        margin: 14px 0;
        resize: vertical;
    }

    .comments {
        margin-top: 22px;
        border-top: 1px solid #dfe7e1;
        padding-top: 20px;
    }

    .error,
    .success {
        padding: 12px 16px;
        margin: 12px 0 20px;
        border-radius: 9px;
        font-size: 14px;
    }

    .error {
        background: #fee2e2;
        color: #991b1b;
    }

    .success {
        background: #dcfce7;
        color: #166534;
    }

    .table-wrap {
        overflow-x: auto;
    }

    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 14px;
    }

    th,
    td {
        padding: 14px;
        text-align: left;
        border-bottom: 1px solid #e5ebe7;
    }

    th {
        background: #eff5f1;
        color: #38624c;
        white-space: nowrap;
    }

    @media (max-width: 850px) {

        .cards {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .dashboard-split {
            grid-template-columns: 1fr;
            gap: 0;
        }

    }

    @media (max-width: 600px) {

        header {
            padding: 13px 16px;
        }

        nav {
            padding: 8px 12px;
        }

        nav button {
            padding: 8px 10px;
            font-size: 13px;
        }

        main {
            margin-top: 24px;
            padding: 0 14px 28px;
        }

        section {
            padding: 17px;
        }

        .cards {
            gap: 10px;
        }

        .stat-card {
            padding: 15px;
        }

        .stat-card strong {
            font-size: 23px;
        }

        .login-card {
            margin: 36px auto;
        }

        .profile {
            gap: 6px;
        }

    }

    @media (prefers-reduced-motion: reduce) {
        button {
            transition: none;
        }
    }
</style>