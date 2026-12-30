/** An error whose message is for the client. */
export const refuse = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });
