import { dispatch } from "../../../lib/dispatch";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request) { return dispatch(request); }
export async function GET(request) { return handle(request); }
export async function POST(request) { return handle(request); }
export async function PUT(request) { return handle(request); }
export async function PATCH(request) { return handle(request); }
export async function DELETE(request) { return handle(request); }
export async function OPTIONS(request) { return handle(request); }
