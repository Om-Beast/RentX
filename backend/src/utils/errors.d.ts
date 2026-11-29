export class AppError extends Error { constructor(message:string,code:string,status?:number); code:string; statusCode:number; }
export class ConflictError extends AppError { constructor(message:string,code?:string); }
export class ValidationError extends AppError { constructor(message:string); }
export class AuthorizationError extends AppError { constructor(message?:string); }
export class NotFoundError extends AppError { constructor(message?:string); }
