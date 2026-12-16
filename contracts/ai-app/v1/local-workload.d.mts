export function signLocalAiRequest(input:{privateKey:string;subject:string;audience:string;method:string;url:string;body?:string;now?:number;nonce?:string}):string
export function verifyLocalAiRequest(input:{proof:string;publicKey:string;subject:string;audience:string;method:string;url:string;body?:string;now?:number}):{jti:string}
