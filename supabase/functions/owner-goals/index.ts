import {createClient} from 'jsr:@supabase/supabase-js@2';
import {ownerGoalsHandler} from './handler.ts';

const url=Deno.env.get('SUPABASE_URL')!;
const opts={auth:{persistSession:false,autoRefreshToken:false}};
const session=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,opts);
const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,opts);

Deno.serve(ownerGoalsHandler({
  async user(token){
    const {data,error}=await session.auth.getUser(token);
    return error||!data.user?null:data.user;
  },
  async rpc(name,args){
    return await admin.rpc(name,args);
  },
}));
