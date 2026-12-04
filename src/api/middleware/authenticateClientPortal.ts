import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { createHash } from 'node:crypto';
import { AppError } from '../errors/AppError';

export function authenticateClientPortal(db:Pool){
  return async(req:Request,_res:Response,next:NextFunction):Promise<void>=>{
    const header=req.headers.authorization;
    if(!header?.startsWith('Bearer '))return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED','Connectez-vous à votre espace annonceur.',401));
    const token=header.slice(7);
    if(!/^[A-Za-z0-9_-]{40,60}$/.test(token))return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED','Session annonceur invalide.',401));
    try{
      const hash=createHash('sha256').update(token).digest('hex');
      const {rows}=await db.query(
        `SELECT email,auth_method FROM client_portal_session WHERE token_hash=$1
         AND revoked_at IS NULL AND expires_at>NOW()`,[hash]);
      if(!rows[0])return next(new AppError('CLIENT_PORTAL_UNAUTHENTICATED','Session expirée. Reconnectez-vous.',401));
      req.clientPortalEmail=String(rows[0].email);
      req.clientPortalAuthMethod=rows[0].auth_method==='PASSWORD'?'PASSWORD':'OTP';
      await db.query('UPDATE client_portal_session SET last_used_at=NOW() WHERE token_hash=$1',[hash]);
      next();
    }catch(error){next(error);}
  };
}
