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

    // KI-Einsatzempfehlung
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

            const params = new URLSearchParams(
                window.location.search
            );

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

            assignments = await call<Assignment[]>(
                '/api/assignments'
            );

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
            cancellationDeadline:
                job.cancellationDeadline.slice(0, 16),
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
    <h2>Club<span>Points</span></h2>

    {#if member}
        <div class="profile">
            <span class="role">{member.role}</span>
            <span>{member.firstName} {member.lastName}</span>
            <button onclick={logout}>Abmelden</button>
        </div>
    {/if}
</header>

{#if loading}

    <main><p>ClubPoints wird geladen...</p></main>

{:else if !member}

    <main>
        <section class="login-card">
            <h1>Willkommen bei ClubPoints</h1>
            <p>Deine Vereinseinsätze und Punkte an einem Ort.</p>

            {#if error}
                <p class="error">{error}</p>
            {/if}

            <button onclick={login} disabled={!auth0}>
                Anmelden
            </button>
        </section>
    </main>

{:else}

    <nav>
        <button class:active={tab === 'dashboard'}
            onclick={() => tab = 'dashboard'}>Übersicht</button>

        <button class:active={tab === 'assignments'}
            onclick={() => tab = 'assignments'}>
            {member.role === 'ADMIN' ? 'Zuweisungen' : 'Meine Einsätze'}
        </button>

        <button class:active={tab === 'replacements'}
            onclick={() => tab = 'replacements'}>Ersatzbörse</button>

        {#if member.role === 'ADMIN'}
            <button class:active={tab === 'jobs'}
                onclick={() => tab = 'jobs'}>Einsatzverwaltung</button>

            <button class:active={tab === 'members'}
                onclick={() => tab = 'members'}>Mitglieder</button>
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
            <p>Aktion wird verarbeitet...</p>
        {/if}

        {#if tab === 'dashboard'}

            <h1>Willkommen, {member.firstName}!</h1>
            <p class="muted">{member.team} · {member.role}</p>

            <div class="cards">
                <article>
                    <p>Gesammelte Punkte</p>
                    <strong>{member.points}</strong>
                </article>

                <article>
                    <p>Jahresziel</p>
                    <strong>{member.targetPoints}</strong>
                </article>

                <article>
                    <p>Fehlende Punkte</p>
                    <strong>
                        {Math.max(0,
                            member.targetPoints - member.points)}
                    </strong>
                </article>

                <article>
                    <p>Offener Zielbetrag</p>
                    <strong>
                        CHF {Math.max(0,
                            member.targetPoints - member.points) * 20}
                    </strong>
                </article>
            </div>

            <section>
                <h2>Mein Punktefortschritt</h2>

                <progress
                    value={member.points}
                    max={Math.max(1, member.targetPoints)}>
                </progress>

                <p>{member.points} von {member.targetPoints} Punkten</p>
            </section>

            <!-- KI-Einsatzempfehlung -->
            <section>
                <h2>KI-Einsatzempfehlung</h2>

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

            <section>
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
                    <p>Aktuell sind keine Einsätze vorhanden.</p>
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
                                    <option value={j.id}>
                                        {j.title}
                                    </option>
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
                    <h3>{jobName(assignment.jobId)}</h3>

                    {#if member.role === 'ADMIN'}
                        <p>{memberName(assignment.memberId)}</p>
                    {/if}

                    <p>
                        Einsatzbeginn:
                        {formatDate(
                            jobs.find(j => j.id === assignment.jobId)
                                ?.startTime
                        )}
                    </p>

                    <p>
                        Absagefrist:
                        {formatDate(
                            jobs.find(j => j.id === assignment.jobId)
                                ?.cancellationDeadline
                        )}
                    </p>

                    <span class="tag">
                        {statusLabels[assignment.status]
                            ?? assignment.status}
                    </span>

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
                    <h3>Ersatzanfrage</h3>

                    <span class="tag">
                        {statusLabels[request.status] ?? request.status}
                    </span>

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

                                    <small>
                                        {formatDate(comment.createdAt)}
                                    </small>
                                </div>
                            {:else}
                                <p>Noch keine Kommentare.</p>
                            {/each}

                            <textarea
                                bind:value={commentMessage}
                                placeholder="Kommentar schreiben..."
                                maxlength="1000">
                            </textarea>

                            <button onclick={createComment} disabled={busy}>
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
                <section>Aktuell sind keine Ersatzanfragen vorhanden.</section>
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
                            <button type="button" class="secondary"
                                onclick={resetJobForm}>
                                Abbrechen
                            </button>
                        {/if}
                    </div>
                </form>
            </section>

            {#each jobs as job}
                <section>
                    <h3>{job.title}</h3>
                    <p>{job.description}</p>
                    <p>{job.location} · {formatDate(job.startTime)}</p>
                    <p>{job.points} Punkte · {job.requiredMembers} Mitglieder</p>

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
        font-family: Arial, sans-serif;
        background: #f2f6f4;
        color: #17251e;
    }

    header {
        padding: 18px 6%;
        background: #142e22;
        color: white;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 15px;
        flex-wrap: wrap;
    }

    header h2 {
        margin: 0;
        font-size: 25px;
    }

    header h2 span {
        color: #75dc9d;
    }

    .profile, .actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
    }

    .role {
        background: #ffffff20;
        padding: 7px 10px;
        border-radius: 6px;
        font-size: 12px;
    }

    nav {
        background: white;
        border-bottom: 1px solid #dce5df;
        padding: 12px 6%;
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }

    nav button {
        background: transparent;
        color: #355344;
    }

    nav button.active {
        background: #dcefe3;
        color: #12623f;
        font-weight: bold;
    }

    main {
        max-width: 1150px;
        margin: 35px auto;
        padding: 0 24px;
    }

    h1 {
        font-size: 30px;
        margin-bottom: 10px;
    }

    h2 {
        font-size: 21px;
    }

    h3 {
        margin-top: 0;
    }

    button {
        padding: 11px 18px;
        background: #18794e;
        color: white;
        border: 0;
        border-radius: 8px;
        cursor: pointer;
        font-size: 14px;
    }

    button:hover {
        filter: brightness(0.93);
    }

    button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    .secondary {
        background: #e7eeea;
        color: #274a36;
    }

    .danger {
        background: #b83e38;
    }

    section, article {
        background: white;
        border: 1px solid #dfe7e1;
        border-radius: 12px;
        padding: 24px;
        margin-bottom: 18px;
    }

    .login-card {
        max-width: 480px;
        margin: 100px auto;
        text-align: center;
        padding: 40px;
    }

    .cards {
        display: grid;
        grid-template-columns:
            repeat(auto-fit, minmax(200px, 1fr));
        gap: 16px;
        margin-top: 30px;
    }

    article p, .muted {
        color: #627269;
    }

    article strong {
        color: #18794e;
        font-size: 30px;
    }

    progress {
        width: 100%;
        height: 20px;
        accent-color: #18794e;
    }

    .ai-recommendation {
        background: #e1f1e6;
        padding: 20px;
        margin-top: 20px;
        border-radius: 8px;
        line-height: 1.7;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }

    .item {
        padding: 16px 0;
        border-bottom: 1px solid #e2eae4;
    }

    .item:last-child {
        border-bottom: 0;
    }

    .tag {
        display: inline-block;
        background: #e1f1e6;
        color: #16613d;
        padding: 6px 12px;
        border-radius: 20px;
        font-size: 13px;
    }

    .actions {
        margin-top: 18px;
    }

    .form-grid {
        display: grid;
        grid-template-columns:
            repeat(auto-fit, minmax(240px, 1fr));
        gap: 15px;
    }

    label {
        display: block;
        font-weight: bold;
        margin-bottom: 14px;
        font-size: 14px;
    }

    input, textarea, select {
        display: block;
        width: 100%;
        margin-top: 8px;
        padding: 12px;
        font: inherit;
        font-weight: normal;
        border: 1px solid #cddad1;
        border-radius: 7px;
        background: white;
    }

    textarea {
        min-height: 85px;
        margin: 14px 0;
        resize: vertical;
    }

    .comments {
        margin-top: 22px;
        border-top: 1px solid #dfe7e1;
        padding-top: 20px;
    }

    .error, .success {
        padding: 15px;
        margin-bottom: 20px;
        border-radius: 8px;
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
    }

    th, td {
        padding: 14px;
        text-align: left;
        border-bottom: 1px solid #dfe7e1;
    }

    th {
        background: #e7f1eb;
    }

    @media (max-width: 600px) {
        main {
            padding: 0 14px;
        }

        section {
            padding: 17px;
        }

        h1 {
            font-size: 25px;
        }
    }
</style>