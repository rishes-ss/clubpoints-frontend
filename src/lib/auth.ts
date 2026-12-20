import { createAuth0Client } from '@auth0/auth0-spa-js';

import {
    PUBLIC_AUTH0_DOMAIN,
    PUBLIC_AUTH0_CLIENT_ID,
    PUBLIC_AUTH0_AUDIENCE
} from '$app/env/public';

export async function initializeAuth() {

    if (
        !PUBLIC_AUTH0_DOMAIN ||
        !PUBLIC_AUTH0_CLIENT_ID ||
        !PUBLIC_AUTH0_AUDIENCE
    ) {
        throw new Error('Auth0-Konfiguration fehlt.');
    }

    return await createAuth0Client({
        domain: PUBLIC_AUTH0_DOMAIN,
        clientId: PUBLIC_AUTH0_CLIENT_ID,
        authorizationParams: {
            redirect_uri: window.location.origin,
            audience: PUBLIC_AUTH0_AUDIENCE,
            scope: 'openid profile email'
        }
    });
}