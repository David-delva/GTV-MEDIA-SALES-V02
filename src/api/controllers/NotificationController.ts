import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { Errors } from '../errors/AppError';

export class NotificationController {
  constructor(private readonly db: Pool) {}

  list = async (req:Request,res:Response,next:NextFunction):Promise<void> => {
    try {
      const {rows}=await this.db.query(
        `SELECT id,title,body,event_code,payload->>'reference' AS reference,created_at,read_at
         FROM notification WHERE channel='internal' AND recipient_user_id=$1
         ORDER BY created_at DESC LIMIT 50`,[req.user!.id]
      );
      res.json({success:true,data:rows});
    } catch(error) {next(error);}
  };

  unreadCount = async (req:Request,res:Response,next:NextFunction):Promise<void> => {
    try {
      const {rows}=await this.db.query(
        `SELECT COUNT(*)::int AS count FROM notification
         WHERE channel='internal' AND recipient_user_id=$1 AND read_at IS NULL`,[req.user!.id]
      );
      res.json({success:true,data:{count:Number(rows[0].count)}});
    } catch(error) {next(error);}
  };

  markRead = async (req:Request,res:Response,next:NextFunction):Promise<void> => {
    try {
      const {rowCount}=await this.db.query(
        `UPDATE notification SET read_at=COALESCE(read_at,NOW())
         WHERE id=$1 AND channel='internal' AND recipient_user_id=$2`,[req.params.id,req.user!.id]
      );
      if(!rowCount) return next(Errors.notFound('notification',req.params.id));
      res.json({success:true,data:{id:req.params.id,read:true}});
    } catch(error) {next(error);}
  };
}
