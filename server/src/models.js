import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
  name:{type:String,required:true,trim:true,maxlength:60},
  email:{type:String,required:true,unique:true,lowercase:true,trim:true},
  passwordHash:{type:String,required:true},
  role:{type:String,enum:["fan","admin"],default:"fan"}
},{timestamps:true});

const ballSchema = new mongoose.Schema({
  matchId:{type:String,index:true,required:true}, seq:{type:Number,required:true},
  innings:Number, over:Number, ball:Number, batter:String, bowler:String,
  runs:{type:Number,default:0}, extras:{type:Number,default:0}, extraType:String,
  totalRuns:{type:Number,default:0}, wicket:{type:Boolean,default:false},
  wicketType:String, legal:{type:Boolean,default:true}, commentary:{type:String,default:""},
  createdAt:{type:Date,default:Date.now}
});
ballSchema.index({matchId:1,seq:1},{unique:true});
const predictionSchema = new mongoose.Schema({
  matchId:String,userId:{type:mongoose.Schema.Types.ObjectId,ref:"User"},
  innings:Number,over:Number,bucket:{type:String,enum:["0-5","6-10","11+"]},
  points:{type:Number,default:0},scored:{type:Boolean,default:false}
},{timestamps:true});
predictionSchema.index({matchId:1,userId:1,innings:1,over:1},{unique:true});
const chatSchema = new mongoose.Schema({
  matchId:String,userId:{type:mongoose.Schema.Types.ObjectId,ref:"User"},
  name:String,text:{type:String,required:true,maxlength:300},createdAt:{type:Date,default:Date.now}
});
chatSchema.index({matchId:1,createdAt:-1});
const counterSchema = new mongoose.Schema({_id:String,seq:{type:Number,default:0}});
export const User=mongoose.model("User",userSchema);
export const Ball=mongoose.model("Ball",ballSchema);
export const Prediction=mongoose.model("Prediction",predictionSchema);
export const Chat=mongoose.model("Chat",chatSchema);
export const Counter=mongoose.model("Counter",counterSchema);
