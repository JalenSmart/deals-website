export type Account={id:string;email:string;emailVerified:true;needsProfile:boolean;profile:{username:string;favoriteStores:string[];phone:string|null;phoneVerified:boolean}|null};
export type AccountDisabled={configured:false;signInAvailable:false;account:null;captcha:{required:false;provider:null;siteKey:null};message?:string};
export type AccountReadiness=AccountDisabled|{configured:true;signInAvailable:boolean;captcha:{required:boolean;provider:'turnstile'|null;siteKey:string|null};message?:string};
export type AccountResponse={configured?:boolean;account?:Account|null;requested?:boolean;signedOut?:boolean;serverRevoked?:boolean;error?:string;code?:string;message?:string;resendAfter?:number;expiresIn?:number};
