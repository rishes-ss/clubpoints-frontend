import { PUBLIC_API_BASE_URL } from '$app/env/public';

export async function api<T>(
    path: string,
    token: string,
    method = 'GET',
    data?: unknown
): Promise<T> {

    const response = await fetch(
        `${PUBLIC_API_BASE_URL}${path}`,
        {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: data === undefined
                ? undefined
                : JSON.stringify(data)
        }
    );

    if (!response.ok) {
        throw new Error(
            `API error: ${response.status} ${response.statusText}`
        );
    }

    const text = await response.text();

    return text ? JSON.parse(text) as T : undefined as T;
}